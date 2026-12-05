import { Schema, model, Types } from 'mongoose';

/**
 * En qué momento se calificó. Hoy solo al terminar de comprar; más adelante
 * se suma 'delivery', cuando el pedido llega, sin tocar lo que ya hay.
 */
export type ReviewStage = 'purchase';

/** Las etiquetas que se ofrecen al calificar la compra. Cerradas: así se pueden contar. */
export const PURCHASE_TAGS = [
  'Fácil de comprar',
  'Rápido',
  'Buenos precios',
  'Buena variedad',
  'Fotos claras',
  'Me dio confianza',
] as const;

/**
 * Lo que opinó un cliente, atado a un pedido real.
 *
 * Solo califica quien compró: el código de seguimiento del pedido es la llave,
 * y hay una sola calificación por pedido y momento. Así no hay reseñas
 * inventadas, ni a favor ni en contra.
 */
export interface IReview {
  _id: Types.ObjectId;
  tenant: Types.ObjectId;
  order: Types.ObjectId;
  stage: ReviewStage;
  /** Cómo fue comprar: el proceso, de 1 a 5. */
  experience: number;
  /** Qué le pareció la tienda, de 1 a 5. */
  store: number;
  tags: string[];
  comment?: string;
  /** Congelado al calificar: si el cliente cambia de nombre, la reseña no. */
  customerName: string;
  createdAt: Date;
  updatedAt: Date;
}

const score = { type: Number, required: true, min: 1, max: 5 };

const reviewSchema = new Schema<IReview>(
  {
    tenant: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true },
    order: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    stage: { type: String, enum: ['purchase'], default: 'purchase' },
    experience: score,
    store: score,
    tags: { type: [String], default: [] },
    comment: { type: String, trim: true, maxlength: 500 },
    customerName: { type: String, required: true, trim: true },
  },
  { timestamps: true },
);

reviewSchema.index({ order: 1, stage: 1 }, { unique: true });
reviewSchema.index({ tenant: 1, createdAt: -1 });

export const Review = model<IReview>('Review', reviewSchema);
