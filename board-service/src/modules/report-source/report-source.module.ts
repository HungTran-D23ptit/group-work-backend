import { Module } from '@nestjs/common';
import { ReportSourceController } from './controllers/report-source.controller';
import { ReportSourceService } from './services/report-source.service';

@Module({
  controllers: [ReportSourceController],
  providers: [ReportSourceService],
})
export class ReportSourceModule {}
