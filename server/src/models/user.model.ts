import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { USER_ROLES, type UserRole } from '@recruitflow/shared';

export interface UserDocument extends Document {
  _id: Types.ObjectId;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDocument>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    role: {
      type: String,
      enum: USER_ROLES,
      required: true,
      default: 'RECRUITER',
    },
  },
  {
    timestamps: true,
  },
);

userSchema.index({ role: 1 });

export const UserModel = mongoose.model<UserDocument>('User', userSchema);
