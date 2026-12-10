import mongoose, { Schema, type Document, type Types } from 'mongoose';
import {
  EMPLOYMENT_TYPES,
  JOB_STATUSES,
  type EmploymentType,
  type JobStatus,
} from '@recruitflow/shared';

export interface JobDocument extends Document {
  _id: Types.ObjectId;
  title: string;
  department: string;
  location: string;
  employmentType: EmploymentType;
  description: string;
  status: JobStatus;
  assignedRecruiterId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const jobSchema = new Schema<JobDocument>(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 140,
    },
    department: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    location: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    employmentType: {
      type: String,
      enum: EMPLOYMENT_TYPES,
      required: true,
      default: 'FULL_TIME',
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 5000,
    },
    status: {
      type: String,
      enum: JOB_STATUSES,
      required: true,
      default: 'OPEN',
    },
    assignedRecruiterId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

jobSchema.index({ status: 1, assignedRecruiterId: 1 });
jobSchema.index({ title: 'text', department: 'text', description: 'text' });

export const JobModel = mongoose.model<JobDocument>('Job', jobSchema);
