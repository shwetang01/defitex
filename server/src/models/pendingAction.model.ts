import mongoose, { Schema, type Document, type Types } from 'mongoose';
import {
  ACTION_STATUSES,
  ACTION_TYPES,
  type ActionStatus,
  type ActionType,
} from '@recruitflow/shared';

export interface PendingActionDocument extends Document {
  _id: Types.ObjectId;
  actionId: string;
  requestingUserId: Types.ObjectId;
  actionType: ActionType;
  targetCandidateId: Types.ObjectId;
  candidateName: string;
  previousValue: Record<string, unknown>;
  proposedValue: Record<string, unknown>;
  candidateVersion: number;
  payloadHash: string;
  reason: string;
  status: ActionStatus;
  expiresAt: Date;
  executedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const pendingActionSchema = new Schema<PendingActionDocument>(
  {
    actionId: {
      type: String,
      required: true,
      unique: true,
    },
    requestingUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    actionType: {
      type: String,
      enum: ACTION_TYPES,
      required: true,
    },
    targetCandidateId: {
      type: Schema.Types.ObjectId,
      ref: 'Candidate',
      required: true,
    },
    candidateName: {
      type: String,
      required: true,
    },
    previousValue: {
      type: Schema.Types.Mixed,
      required: true,
    },
    proposedValue: {
      type: Schema.Types.Mixed,
      required: true,
    },
    candidateVersion: {
      type: Number,
      required: true,
      min: 1,
    },
    payloadHash: {
      type: String,
      required: true,
    },
    reason: {
      type: String,
      default: '',
      maxlength: 500,
    },
    status: {
      type: String,
      enum: ACTION_STATUSES,
      required: true,
      default: 'PENDING',
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    executedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

pendingActionSchema.index({ requestingUserId: 1, status: 1, createdAt: -1 });
pendingActionSchema.index({ targetCandidateId: 1, status: 1 });
pendingActionSchema.index({ expiresAt: 1 });

export const PendingActionModel = mongoose.model<PendingActionDocument>(
  'PendingAction',
  pendingActionSchema,
);
