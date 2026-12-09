import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Collection, Document, Filter, ObjectId } from 'mongodb';
import { Connection } from 'mongoose';
import { idFilter } from '../../../common/utils/id-filter';

interface ProjectResourceRecord extends Document {
  _id: string | ObjectId;
  projectId?: string | ObjectId;
  deletedAt?: Date | null;
  acceptance?: { status?: unknown; [field: string]: unknown } | null;
}

@Injectable()
export class ProjectResourceService {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  async assertRequirementInProject(
    projectId: string,
    requirementId: string,
    session?: ClientSession,
  ): Promise<void> {
    const requirement = await this.requirements().findOne(
      this.filter(projectId, requirementId),
      { session },
    );
    if (!requirement) {
      throw new NotFoundException('Requirement was not found in this project');
    }
  }

  async isRequirementAccepted(
    projectId: string,
    requirementId: string,
  ): Promise<boolean> {
    const requirement = await this.requirements().findOne(
      this.filter(projectId, requirementId),
    );
    return (
      typeof requirement?.acceptance?.status === 'string' &&
      requirement.acceptance.status.toUpperCase() === 'ACCEPTED'
    );
  }

  async acceptRequirement(
    projectId: string,
    requirementId: string,
    acceptedBy: string,
    comment: string,
  ): Promise<void> {
    const result = await this.requirements().updateOne(
      this.filter(projectId, requirementId),
      {
        $set: {
          acceptance: {
            status: 'ACCEPTED',
            comment,
            acceptedBy,
            acceptedAt: new Date(),
          },
          updatedAt: new Date(),
        },
      },
    );

    if (result.matchedCount === 0) {
      throw new NotFoundException('Requirement was not found in this project');
    }
  }

  private filter(
    projectId: string,
    requirementId: string,
  ): Filter<ProjectResourceRecord> {
    return {
      _id: idFilter(requirementId),
      projectId: idFilter(projectId),
      deletedAt: null,
    };
  }

  private requirements(): Collection<ProjectResourceRecord> {
    return this.connection.db!.collection<ProjectResourceRecord>(
      'requirements',
    );
  }
}
