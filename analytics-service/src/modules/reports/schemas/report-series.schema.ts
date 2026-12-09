import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

@Schema({ _id: false })
export class SeriesActiveLink {
  @Prop({ required: true })
  linkId!: string;

  @Prop({ required: true })
  parentReportId!: string;

  @Prop({ type: String, default: null })
  childReportId!: string | null;

  @Prop({ type: Date, default: null })
  createdAt?: Date | null;

  @Prop({ type: Date, default: null })
  expiresAt?: Date | null;
}

export const SeriesActiveLinkSchema = SchemaFactory.createForClass(SeriesActiveLink);

@Schema({ _id: false })
export class SeriesPendingDelete {
  @Prop({ required: true })
  lockId!: string;

  @Prop({ required: true })
  reportId!: string;

  @Prop({ type: Date, required: true })
  createdAt!: Date;

  @Prop({ type: Date, required: true })
  expiresAt!: Date;
}

export const SeriesPendingDeleteSchema = SchemaFactory.createForClass(SeriesPendingDelete);

@Schema({ timestamps: true, collection: 'report_series', autoIndex: false })
export class ReportSeries {
  @Prop({ required: true })
  projectId!: string;

  @Prop({ required: true })
  seriesId!: string;

  @Prop({ required: true, min: 1 })
  lastVersion!: number;

  @Prop({ type: [SeriesActiveLinkSchema], default: [] })
  activeLinks!: SeriesActiveLink[];

  @Prop({ type: [SeriesPendingDeleteSchema], default: [] })
  pendingDeletes!: SeriesPendingDelete[];

  @Prop({ type: [String], default: [] })
  deletedReportIds!: string[];
}

export type ReportSeriesDocument = HydratedDocument<ReportSeries>;
export const ReportSeriesSchema = SchemaFactory.createForClass(ReportSeries);
ReportSeriesSchema.index({ projectId: 1, seriesId: 1 }, { unique: true });
