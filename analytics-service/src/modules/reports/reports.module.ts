import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CommonModule } from '../../common/common.module';
import { AnalysisModule } from '../analysis/analysis.module';
import { ReportsController } from './controllers/reports.controller';
import { ReportsRepository } from './repositories/reports.repository';
import { ReportSeries, ReportSeriesSchema } from './schemas/report-series.schema';
import { Report, ReportSchema } from './schemas/report.schema';
import { ReportsExportService } from './services/reports-export.service';
import { ReportsMigrationService } from './services/reports-migration.service';
import { ReportsService } from './services/reports.service';

@Module({
  imports: [
    CommonModule,
    AnalysisModule,
    MongooseModule.forFeature([
      { name: Report.name, schema: ReportSchema },
      { name: ReportSeries.name, schema: ReportSeriesSchema },
    ]),
  ],
  controllers: [ReportsController],
  providers: [ReportsMigrationService, ReportsRepository, ReportsExportService, ReportsService],
  exports: [ReportsService, ReportsMigrationService, ReportsExportService],
})
export class ReportsModule {}
