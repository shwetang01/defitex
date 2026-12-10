import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { HIRING_STAGES, type HiringStage } from '@recruitflow/shared';

export interface CandidateDocument extends Document {
  _id: Types.ObjectId;
  fullName: string;
  email: string;
  phone: string | null;
  jobId: Types.ObjectId;
  skills: string[];
  yearsOfExperience: number;
  noticePeriodDays: number | null;
  stage: HiringStage;
  notes: string;
  assignedRecruiterId: Types.ObjectId;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

const candidateSchema = new Schema<CandidateDocument>(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 140,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    phone: {
      type: String,
      default: null,
      trim: true,
      maxlength: 30,
    },
    jobId: {
      type: Schema.Types.ObjectId,
      ref: 'Job',
      required: true,
    },
    skills: {
      type: [String],
      default: [],
    },
    yearsOfExperience: {
      type: Number,
      required: true,
      min: 0,
      max: 60,
      default: 0,
    },
    noticePeriodDays: {
      type: Number,
      default: null,
      min: 0,
      max: 365,
    },
    stage: {
      type: String,
      enum: HIRING_STAGES,
      required: true,
      default: 'APPLIED',
    },
    notes: {
      type: String,
      default: '',
      maxlength: 4000,
    },
    assignedRecruiterId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    version: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },
  },
  {
    timestamps: true,
  },
);

// Enforce duplicate policy at the database layer: one email per job opening
candidateSchema.index({ email: 1, jobId: 1 }, { unique: true });
candidateSchema.index({ assignedRecruiterId: 1, stage: 1 });
candidateSchema.index({ jobId: 1, stage: 1 });
candidateSchema.index({ noticePeriodDays: 1 });
candidateSchema.index({ skills: 1 });

export const CandidateModel = mongoose.model<CandidateDocument>('Candidate', candidateSchema);
