import {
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
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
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
import { MIME_EXTENSIONS } from '../../../common/storage/file-types';
import { createFileUploadInterceptor } from '../../../common/storage/file-upload.interceptor';
import { EvidenceResponse } from '../../requirements-evidence/services/evidence-record.service';
import { DocumentEvidenceLinkDto } from '../dtos/document-evidence-link.dto';
import { DocumentQueryDto } from '../dtos/document-query.dto';
import { DocumentUpdateDto } from '../dtos/document-update.dto';
import { DocumentUploadDto } from '../dtos/document-upload.dto';
import { DocumentManagementService } from '../services/document-management.service';
import { DocumentQueryService } from '../services/document-query.service';
import { DocumentResponse } from '../services/document-record.service';
import { DocumentUploadService } from '../services/document-upload.service';

const DOCUMENT_MIME_TYPES: ReadonlySet<string> = new Set(
  Object.keys(MIME_EXTENSIONS),
);

const documentFileSchema = {
  type: 'object',
  properties: {
    title: { type: 'string', maxLength: 160 },
    description: { type: 'string', maxLength: 4000 },
    tags: { type: 'string', description: 'Comma-separated tags' },
    file: { type: 'string', format: 'binary' },
  },
};

@ApiTags('Work - Document Library')
@ApiBearerAuth()
@UseGuards(ProjectMembershipGuard)
@Controller('work/projects/:projectId/documents')
export class DocumentsController {
  constructor(
    private readonly queryService: DocumentQueryService,
    private readonly uploadService: DocumentUploadService,
    private readonly managementService: DocumentManagementService,
  ) {}

  @Get()
  @ResponseMessage('Lấy danh sách tài liệu dự án thành công')
  @ApiOperation({
    summary: 'Search, filter, sort, and paginate the project document library',
  })
  findMany(
    @Param('projectId') projectId: string,
    @Query() query: DocumentQueryDto,
  ) {
    return this.queryService.findMany(projectId, query);
  }

  @Post()
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @ProjectPermissions('document.upload')
  @ResponseMessage('Tải lên tài liệu thành công')
  @UseInterceptors(createFileUploadInterceptor(DOCUMENT_MIME_TYPES))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: { ...documentFileSchema, required: ['title', 'file'] },
  })
  @LogActivity<DocumentResponse>({
    action: 'DOCUMENT_UPLOADED',
    entityType: 'DOCUMENT',
    entityId: ({ response }) => response.id,
    summary: ({ response }) => `Uploaded document "${response.title}"`,
    metadata: ({ response }) => ({
      mimeType: response.mimeType,
      sizeBytes: response.sizeBytes,
    }),
  })
  @ApiOperation({ summary: 'Upload a document to the project library' })
  @ApiResponse({ status: 400, description: 'Missing or unsupported file' })
  @ApiResponse({ status: 403, description: 'Viewers cannot upload' })
  upload(
    @Param('projectId') projectId: string,
    @Body() dto: DocumentUploadDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @ProjectAccess() access: ProjectAccessContext,
  ): Promise<DocumentResponse> {
    return this.uploadService.upload(projectId, dto, file, access);
  }

  @Get(':documentId')
  @ResponseMessage('Lấy chi tiết tài liệu thành công')
  @ApiOperation({ summary: 'Get document metadata and version history' })
  findOne(
    @Param('projectId') projectId: string,
    @Param('documentId') documentId: string,
  ): Promise<DocumentResponse> {
    return this.queryService.findOne(projectId, documentId);
  }

  @Get(':documentId/file')
  @ApiOperation({
    summary: 'Download a document after checking current project membership',
  })
  download(
    @Param('projectId') projectId: string,
    @Param('documentId') documentId: string,
  ): Promise<StreamableFile> {
    return this.queryService.openFile(projectId, documentId);
  }

  @Patch(':documentId')
  @ProjectPermissions('document.upload')
  @ResponseMessage('Cập nhật tài liệu thành công')
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @UseInterceptors(createFileUploadInterceptor(DOCUMENT_MIME_TYPES))
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiBody({ schema: documentFileSchema })
  @LogActivity<DocumentResponse>({
    action: 'DOCUMENT_UPDATED',
    entityType: 'DOCUMENT',
    entityId: ({ response }) => response.id,
    summary: ({ response }) =>
      `Updated document "${response.title}" to version ${response.version}`,
    metadata: ({ response }) => ({ version: response.version }),
  })
  @ApiOperation({
    summary: 'Edit document metadata or replace its file',
    description:
      'Owners can edit any document, Members only their own. A file used by active evidence cannot be replaced.',
  })
  @ApiResponse({ status: 403, description: 'Member editing another member\'s document' })
  @ApiResponse({ status: 409, description: 'File is used as active evidence' })
  update(
    @Param('projectId') projectId: string,
    @Param('documentId') documentId: string,
    @Body() dto: DocumentUpdateDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @ProjectAccess() access: ProjectAccessContext,
  ): Promise<DocumentResponse> {
    return this.managementService.update(
      projectId,
      documentId,
      dto,
      file,
      access,
    );
  }

  @Delete(':documentId')
  @ProjectPermissions('document.delete')
  @ResponseMessage('Xóa tài liệu thành công')
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @HttpCode(HttpStatus.NO_CONTENT)
  @LogActivity<void>({
    action: 'DOCUMENT_DELETED',
    entityType: 'DOCUMENT',
    entityId: ({ params }) => params.documentId,
    summary: () => 'Deleted a document from the library',
  })
  @ApiOperation({
    summary: 'Delete a document from the library',
    description:
      'Documents referenced by active evidence cannot be deleted; files that were ever used as evidence are kept on disk.',
  })
  @ApiResponse({ status: 204, description: 'Document deleted' })
  @ApiResponse({ status: 409, description: 'Document is used as active evidence' })
  remove(
    @Param('projectId') projectId: string,
    @Param('documentId') documentId: string,
    @ProjectAccess() access: ProjectAccessContext,
  ): Promise<void> {
    return this.managementService.remove(projectId, documentId, access);
  }

  @Post(':documentId/evidence')
  @ProjectPermissions('evidence.submit')
  @ResponseMessage('Gắn tài liệu làm minh chứng thành công')
  @ProjectRoles(ProjectRole.OWNER, ProjectRole.MEMBER)
  @LogActivity<EvidenceResponse>({
    action: 'DOCUMENT_LINKED_AS_EVIDENCE',
    entityType: 'DOCUMENT',
    entityId: ({ params }) => params.documentId,
    summary: ({ response }) =>
      `Used a document as evidence "${response.title}"`,
    metadata: ({ response }) => ({
      evidenceId: response.id,
      taskId: response.taskId,
      documentVersion: response.documentVersion,
    }),
  })
  @ApiOperation({
    summary: 'Use a library document as evidence for a task or requirements',
    description:
      'Creates evidence that references this document version; the evidence policy and project checks of evidence submission apply.',
  })
  linkAsEvidence(
    @Param('projectId') projectId: string,
    @Param('documentId') documentId: string,
    @Body() dto: DocumentEvidenceLinkDto,
    @ProjectAccess() access: ProjectAccessContext,
  ): Promise<EvidenceResponse> {
    return this.managementService.linkAsEvidence(
      projectId,
      documentId,
      dto,
      access,
    );
  }

  @Get(':documentId/evidence')
  @ResponseMessage('Lấy danh sách minh chứng liên kết tài liệu thành công')
  @ApiOperation({ summary: 'List evidence that references this document' })
  findEvidence(
    @Param('projectId') projectId: string,
    @Param('documentId') documentId: string,
  ): Promise<EvidenceResponse[]> {
    return this.managementService.findEvidenceReferences(projectId, documentId);
  }
}
