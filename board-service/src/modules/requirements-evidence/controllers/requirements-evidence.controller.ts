import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  ProjectAccessContext,
  ProjectRole,
} from '../../../common/access/project-access.types';
import { LogActivity } from '../../../common/decorators/log-activity.decorator';
import { ProjectAccess } from '../../../common/decorators/project-access.decorator';
import { ProjectPermissions } from '../../../common/decorators/project-permissions.decorator';
import { ProjectRoles } from '../../../common/decorators/project-roles.decorator';
import { ResponseMessage } from '../../../common/decorators/response-message.decorator';
import { ProjectMembershipGuard } from '../../../common/guards/project-membership.guard';
import { EvidenceLinkSubmitDto } from '../dtos/evidence-link-submit.dto';
import { EvidenceQueryDto } from '../dtos/evidence-query.dto';
import { EvidenceReviewDto } from '../dtos/evidence-review.dto';
import { EvidenceSubmitDto } from '../dtos/evidence-submit.dto';
import { EvidenceUpdateDto } from '../dtos/evidence-update.dto';
import { RequirementAcceptanceDto } from '../dtos/requirement-acceptance.dto';
import { RequirementEvidenceLinkDto } from '../dtos/requirement-evidence-link.dto';
import { EvidenceStatus } from '../schemas/evidence.schema';
import { EvidenceLifecycleService } from '../services/evidence-lifecycle.service';
import { EvidenceQueryService } from '../services/evidence-query.service';
import { EvidenceResponse } from '../services/evidence-record.service';
import { EvidenceSubmissionService } from '../services/evidence-submission.service';
import { RequirementEvidenceService } from '../services/requirement-evidence.service';

const MAX_EVIDENCE_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_EVIDENCE_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const evidenceFileInterceptor = () =>
  FileInterceptor('file', {
    limits: { fileSize: MAX_EVIDENCE_FILE_SIZE },
    fileFilter: (_request, file, callback) => {
      if (!ALLOWED_EVIDENCE_MIME_TYPES.has(file.mimetype)) {
        callback(
          new BadRequestException('Unsupported evidence file type'),
          false,
        );
        return;
      }
      callback(null, true);
    },
  });

const evidenceActivity = (
  action: string,
  verb: string,
) =>
  LogActivity<EvidenceResponse>({
    action,
    entityType: 'EVIDENCE',
    entityId: ({ response }) => response.id,
    summary: ({ response }) =>
      action === 'EVIDENCE_SUBMITTED'
        ? `Đã nộp minh chứng "${response.title}"`
        : `${verb} minh chứng "${response.title}"`,
    metadata: ({ response }) => ({
      taskId: response.taskId,
      status: response.status,
      version: response.version,
    }),
    ...(action === 'EVIDENCE_SUBMITTED'
      ? {
          notifyOwners: ({ response }) => ({
            type: 'EVIDENCE_SUBMITTED',
            title: `Có minh chứng mới chờ duyệt: "${response.title}"`,
            target: { type: 'EVIDENCE', id: response.id, taskId: response.taskId },
          }),
        }
      : {}),
  });

@ApiTags('Work - Requirements and Evidence')
@ApiBearerAuth()
@UseGuards(ProjectMembershipGuard)
@Controller('work/projects/:projectId')
export class RequirementsEvidenceController {
  constructor(
    private readonly evidenceQueryService: EvidenceQueryService,
    private readonly evidenceSubmissionService: EvidenceSubmissionService,
    private readonly evidenceLifecycleService: EvidenceLifecycleService,
    private readonly requirementEvidenceService: RequirementEvidenceService,
  ) {}

  @Post('requirements/:requirementId/evidence-links')
  @ResponseMessage('Liên kết yêu cầu với công việc và minh chứng thành công')
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @LogActivity<{ requirementId: string; taskId: string; evidenceId: string }>({
    action: 'REQUIREMENT_EVIDENCE_LINKED',
    entityType: 'REQUIREMENT',
    entityId: ({ response }) => response.requirementId,
    summary: () => 'Linked a requirement, task, and evidence',
    metadata: ({ response }) => ({
      taskId: response.taskId,
      evidenceId: response.evidenceId,
    }),
  })
  @ApiOperation({
    summary: 'Link a project requirement, task, and evidence',
  })
  @ApiBody({ type: RequirementEvidenceLinkDto })
  linkRequirementTaskEvidence(
    @Param('projectId') projectId: string,
    @Param('requirementId') requirementId: string,
    @Body() dto: RequirementEvidenceLinkDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.requirementEvidenceService.linkRequirementTaskEvidence(
      projectId,
      requirementId,
      dto,
      access,
    );
  }

  @Get('requirements/:requirementId/evidence-links')
  @ResponseMessage('Lấy danh sách minh chứng của yêu cầu thành công')
  @ApiOperation({ summary: 'List evidence links for a requirement' })
  findRequirementLinks(
    @Param('projectId') projectId: string,
    @Param('requirementId') requirementId: string,
  ) {
    return this.requirementEvidenceService.findRequirementLinks(
      projectId,
      requirementId,
    );
  }

  @Delete('requirements/:requirementId/evidence-links/:linkId')
  @ResponseMessage('Gỡ liên kết minh chứng khỏi yêu cầu thành công')
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @LogActivity<{ requirementId: string; taskId: string; evidenceId: string }>({
    action: 'REQUIREMENT_EVIDENCE_UNLINKED',
    entityType: 'REQUIREMENT',
    entityId: ({ response }) => response.requirementId,
    summary: () => 'Removed a requirement, task, and evidence link',
    metadata: ({ response }) => ({
      taskId: response.taskId,
      evidenceId: response.evidenceId,
    }),
  })
  @ApiOperation({
    summary: 'Remove a requirement, task, and evidence link',
    description:
      'Owner removes any link; a Member removes only links they created. Blocked once the requirement is accepted.',
  })
  unlinkRequirementTaskEvidence(
    @Param('projectId') projectId: string,
    @Param('requirementId') requirementId: string,
    @Param('linkId') linkId: string,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.requirementEvidenceService.unlinkRequirementEvidence(
      projectId,
      requirementId,
      linkId,
      access,
    );
  }

  @Post('requirements/:requirementId/acceptance')
  @ProjectPermissions('requirement.manage')
  @ResponseMessage('Xác nhận hoàn thành yêu cầu thành công')
  @ProjectRoles(ProjectRole.OWNER)
  @HttpCode(HttpStatus.OK)
  @LogActivity<{ requirementId: string }>({
    action: 'REQUIREMENT_ACCEPTED',
    entityType: 'REQUIREMENT',
    entityId: ({ response }) => response.requirementId,
    summary: () => 'Confirmed that a requirement has been met',
  })
  @ApiOperation({
    summary: 'Confirm that a requirement has been met',
    description:
      'Requires the requirement.manage permission (Owner by default). Does not change the linked task status.',
  })
  acceptRequirement(
    @Param('projectId') projectId: string,
    @Param('requirementId') requirementId: string,
    @Body() dto: RequirementAcceptanceDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.requirementEvidenceService.acceptRequirement(
      projectId,
      requirementId,
      dto,
      access,
    );
  }

  @Get('evidence')
  @ResponseMessage('Lấy danh sách minh chứng dự án thành công')
  @ApiOperation({
    summary: 'List and filter project evidence',
    description:
      'All filters are combined; results are paginated newest-first.',
  })
  findMany(
    @Param('projectId') projectId: string,
    @Query() query: EvidenceQueryDto,
  ) {
    return this.evidenceQueryService.findMany(projectId, query);
  }

  @Post('evidence')
  @ProjectPermissions('evidence.submit')
  @ResponseMessage('Nộp tệp minh chứng thành công')
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @evidenceActivity('EVIDENCE_SUBMITTED', 'Submitted')
  @UseInterceptors(evidenceFileInterceptor())
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['title', 'file'],
      properties: {
        title: { type: 'string', maxLength: 160 },
        description: { type: 'string', maxLength: 4000 },
        taskId: { type: 'string' },
        requirementIds: {
          type: 'string',
          description: 'Comma-separated requirement IDs',
        },
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiOperation({
    summary: 'Submit file evidence and optionally attach it to a task/requirements',
  })
  submitFile(
    @Param('projectId') projectId: string,
    @Body() dto: EvidenceSubmitDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    if (!file) {
      throw new BadRequestException('A file is required');
    }
    return this.evidenceSubmissionService.submitFile(
      projectId,
      dto,
      file,
      access,
    );
  }

  @Post('evidence/link')
  @ProjectPermissions('evidence.submit')
  @ResponseMessage('Nộp liên kết minh chứng thành công')
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @evidenceActivity('EVIDENCE_SUBMITTED', 'Submitted')
  @ApiOperation({
    summary: 'Submit link evidence and optionally attach it to a task/requirements',
  })
  submitLink(
    @Param('projectId') projectId: string,
    @Body() dto: EvidenceLinkSubmitDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.evidenceSubmissionService.submitLink(
      projectId,
      dto,
      access,
    );
  }

  @Get('evidence/:evidenceId')
  @ResponseMessage('Lấy chi tiết minh chứng thành công')
  @ApiOperation({ summary: 'Get project evidence details and revision history' })
  findOne(
    @Param('projectId') projectId: string,
    @Param('evidenceId') evidenceId: string,
  ) {
    return this.evidenceQueryService.findOne(projectId, evidenceId);
  }

  @Get('evidence/:evidenceId/file')
  @ApiOperation({
    summary: 'Download evidence file after checking current project membership',
  })
  openFile(
    @Param('projectId') projectId: string,
    @Param('evidenceId') evidenceId: string,
  ): Promise<StreamableFile> {
    return this.evidenceQueryService.openFile(projectId, evidenceId);
  }

  @Patch('evidence/:evidenceId')
  @ResponseMessage('Cập nhật minh chứng thành công')
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @evidenceActivity('EVIDENCE_UPDATED', 'Updated')
  @UseInterceptors(evidenceFileInterceptor())
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiOperation({
    summary: 'Edit evidence while it is submitted or awaiting supplement',
  })
  update(
    @Param('projectId') projectId: string,
    @Param('evidenceId') evidenceId: string,
    @Body() dto: EvidenceUpdateDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.evidenceLifecycleService.update(
      projectId,
      evidenceId,
      dto,
      file,
      access,
    );
  }

  @Post('evidence/:evidenceId/withdraw')
  @ResponseMessage('Thu hồi minh chứng thành công')
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @HttpCode(HttpStatus.OK)
  @evidenceActivity('EVIDENCE_WITHDRAWN', 'Withdrew')
  @ApiOperation({ summary: 'Withdraw evidence submitted by the current user' })
  withdraw(
    @Param('projectId') projectId: string,
    @Param('evidenceId') evidenceId: string,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.evidenceLifecycleService.withdraw(
      projectId,
      evidenceId,
      access,
    );
  }

  @Post('evidence/:evidenceId/replacements')
  @ResponseMessage('Thay thế phiên bản minh chứng thành công')
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @evidenceActivity('EVIDENCE_REPLACED', 'Replaced')
  @UseInterceptors(evidenceFileInterceptor())
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiOperation({
    summary: 'Replace approved evidence with a new version while retaining history',
  })
  replace(
    @Param('projectId') projectId: string,
    @Param('evidenceId') evidenceId: string,
    @Body() dto: EvidenceUpdateDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.evidenceSubmissionService.replace(
      projectId,
      evidenceId,
      dto,
      file,
      access,
    );
  }

  @Post('evidence/:evidenceId/reviews')
  @ProjectPermissions('evidence.review')
  @ResponseMessage('Duyệt minh chứng thành công')
  @ProjectRoles(ProjectRole.OWNER)
  @HttpCode(HttpStatus.OK)
  @LogActivity<EvidenceResponse>({
    action: 'EVIDENCE_REVIEWED',
    entityType: 'EVIDENCE',
    entityId: ({ response }) => response.id,
    summary: ({ response }) =>
      response.status === EvidenceStatus.APPROVED
        ? `Đã duyệt minh chứng "${response.title}"`
        : `Đã yêu cầu bổ sung minh chứng "${response.title}"`,
    metadata: ({ response }) => ({
      taskId: response.taskId,
      status: response.status,
    }),
    notify: ({ response }) => ({
      recipientIds: [response.createdBy],
      type: 'EVIDENCE_REVIEWED',
      title:
        response.status === EvidenceStatus.APPROVED
          ? `Minh chứng "${response.title}" của bạn đã được duyệt`
          : `Minh chứng "${response.title}" của bạn cần bổ sung thêm`,
      target: { type: 'EVIDENCE', id: response.id, taskId: response.taskId },
    }),
  })
  @ApiOperation({
    summary: 'Approve evidence or request supplementary information',
    description: 'Reviewing evidence does not mark its task as Done.',
  })
  review(
    @Param('projectId') projectId: string,
    @Param('evidenceId') evidenceId: string,
    @Body() dto: EvidenceReviewDto,
    @ProjectAccess() access: ProjectAccessContext,
  ) {
    return this.evidenceLifecycleService.review(
      projectId,
      evidenceId,
      dto,
      access,
    );
  }

}
