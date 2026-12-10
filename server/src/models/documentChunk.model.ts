import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface DocumentChunkDocument extends Document {
  _id: Types.ObjectId;
  documentId: Types.ObjectId;
  documentName: string;
  chunkIndex: number;
  heading: string | null;
  pageNumber: number | null;
  content: string;
  keywords: string[];
  uploadedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const documentChunkSchema = new Schema<DocumentChunkDocument>(
  {
    documentId: {
      type: Schema.Types.ObjectId,
      ref: 'PolicyDocument',
      required: true,
    },
    documentName: {
      type: String,
      required: true,
      trim: true,
    },
    chunkIndex: {
      type: Number,
      required: true,
      min: 0,
    },
    heading: {
      type: String,
      default: null,
      trim: true,
    },
    pageNumber: {
      type: Number,
      default: null,
      min: 1,
    },
    content: {
      type: String,
      required: true,
    },
    keywords: {
      type: [String],
      default: [],
    },
    uploadedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

documentChunkSchema.index({ documentId: 1, chunkIndex: 1 }, { unique: true });
documentChunkSchema.index(
  { content: 'text', heading: 'text', documentName: 'text' },
  { weights: { heading: 5, documentName: 3, content: 1 } },
);

export const DocumentChunkModel = mongoose.model<DocumentChunkDocument>(
  'DocumentChunk',
  documentChunkSchema,
);
