import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RequirementController } from './controllers/requirement.controller';
import { RequirementEntity, RequirementSchema } from './schemas/requirement.schema';
import { RequirementService } from './services/requirement.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: RequirementEntity.name, schema: RequirementSchema }])],
  controllers: [RequirementController],
  providers: [RequirementService],
})
export class ProjectRequirementsModule {}
