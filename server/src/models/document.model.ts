import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { USER_ROLES, type UserRole } from '@recruitflow/shared';

export interface PolicyDocument extends Document {
  _id: Types.ObjectId;
  title: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number | null;
  chunkCount: number;
  uploadedBy: Types.ObjectId;
  allowedRoles: UserRole[];
  isDemo: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const policyDocumentSchema = new Schema<PolicyDocument>(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    originalName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    mimeType: {
      type: String,
      required: true,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
    },
    pageCount: {
      type: Number,
      default: null,
    },
    chunkCount: {
      type: Number,
      required: true,
      default: 0,
    },
    uploadedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    allowedRoles: {
      type: [String],
      enum: USER_ROLES,
      default: ['ADMIN', 'RECRUITER', 'VIEWER'],
    },
    isDemo: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  },
);

policyDocumentSchema.index({ uploadedBy: 1, createdAt: -1 });
policyDocumentSchema.index({ allowedRoles: 1 });

export const PolicyDocumentModel = mongoose.model<PolicyDocument>(
  'PolicyDocument',
  policyDocumentSchema,
);
