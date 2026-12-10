import mongoose, { Schema, type Document, type Types } from 'mongoose';
import {
  AUDIT_OUTCOMES,
  USER_ROLES,
  type AuditOutcome,
  type UserRole,
} from '@recruitflow/shared';

export interface AuditLogDocument extends Document {
  _id: Types.ObjectId;
  actorId: Types.ObjectId | null;
  actorName: string | null;
  actorRole: UserRole | null;
  action: string;
  targetEntity: string;
  targetId: string | null;
  previousValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  outcome: AuditOutcome;
  metadata: Record<string, unknown> | null;
  timestamp: Date;
}

const auditLogSchema = new Schema<AuditLogDocument>(
  {
    actorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    actorName: {
      type: String,
      default: null,
    },
    actorRole: {
      type: String,
      enum: USER_ROLES,
      default: null,
    },
    action: {
      type: String,
      required: true,
      trim: true,
    },
    targetEntity: {
      type: String,
      required: true,
      trim: true,
    },
    targetId: {
      type: String,
      default: null,
    },
    previousValue: {
      type: Schema.Types.Mixed,
      default: null,
    },
    newValue: {
      type: Schema.Types.Mixed,
      default: null,
    },
    outcome: {
      type: String,
      enum: AUDIT_OUTCOMES,
      required: true,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: null,
    },
    timestamp: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    timestamps: false,
  },
);

auditLogSchema.index({ timestamp: -1 });
auditLogSchema.index({ actorId: 1, timestamp: -1 });
auditLogSchema.index({ targetEntity: 1, timestamp: -1 });

export const AuditLogModel = mongoose.model<AuditLogDocument>('AuditLog', auditLogSchema);
