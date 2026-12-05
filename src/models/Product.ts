import { Schema, model, Types } from 'mongoose';

export interface IProductVariant {
  name: string;
  priceModifier: number;
}

export type CustomFieldType = 'choice' | 'text' | 'number';

export interface ICustomFieldOption {
  label: string;
  /** Lo que suma al precio si se elige. 0 = no cambia el precio. */
  price: number;
}

/**
 * Algo que el cliente completa al pedir: la talla, el nombre que va en la
 * espalda, el número, la dedicatoria de la torta.
 *
 * Las variantes siguen existiendo y son otra cosa: una lista de versiones del
 * producto con su precio. Esto es lo que se escribe o se elige por pedido, y
 * puede haber varios campos a la vez.
 */
export interface IProductCustomField {
  _id: Types.ObjectId;
  label: string;
  type: CustomFieldType;
  required: boolean;
  /** Solo 'choice'. */
  options: ICustomFieldOption[];
  /** Solo 'text'. */
  maxLength?: number;
  /** Solo 'number'. */
  min?: number;
  max?: number;
  /** 'text' y 'number': lo que suma al precio si el cliente lo completa. */
  price: number;
  /** Ejemplo que se ve en el campo vacío: "PÉREZ". */
  placeholder?: string;
}

export type CatalogKind = 'product' | 'service';

/**
 * 'quoted' means `price` is only a reference: the real one is agreed per order
 * and written into the OrderItem. Typical for services (a sign, a logo design).
 */
export type PricingMode = 'fixed' | 'quoted';

/**
 * Valores que este producto tiene para un filtro configurable.
 * Es una lista porque un mismo producto puede venir, por ejemplo, en varias
 * tallas; al filtrar basta con que coincida uno.
 */
export interface IProductAttribute {
  filter: Types.ObjectId;
  values: string[];
}

export interface IProduct {
  _id: Types.ObjectId;
  tenant: Types.ObjectId;
  kind: CatalogKind;
  pricingMode: PricingMode;
  name: string;
  description?: string;
  price: number;
  images: string[];
  category?: string;
  attributes: IProductAttribute[];
  variants: IProductVariant[];
  customFields: IProductCustomField[];
  /**
   * Filtro al que corresponden las variantes de este producto.
   *
   * Con esto, "S, M, L" se escribe una sola vez: al guardar, esos nombres se
   * agregan al filtro y quedan asignados al producto. Sin esto habria que
   * cargar la misma lista dos veces y mantenerlas sincronizadas a mano.
   */
  variantFilter?: Types.ObjectId;
  /**
   * Dias que toma tenerlo listo. 0 = disponible para recojo inmediato.
   * Fija la fecha mas temprana que el cliente puede elegir al pedirlo.
   */
  preparationDays: number;
  /** Si al pedirlo hay que dejar un adelanto antes de que el negocio lo prepare. */
  requiresAdvance: boolean;
  /** 'percent' = porcentaje del subtotal de la linea; 'fixed' = soles por unidad. */
  advanceType: 'fixed' | 'percent';
  advanceValue: number;
  stock?: number;
  trackStock: boolean;
  /**
   * Desde cuantas unidades avisar. Sin valor propio se usa el del negocio:
   * 5 unidades no significan lo mismo en una floreria que en una bodega.
   */
  lowStockThreshold?: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const variantSchema = new Schema<IProductVariant>(
  {
    name: { type: String, required: true },
    priceModifier: { type: Number, default: 0 },
  },
  { _id: false }
);

const customFieldSchema = new Schema<IProductCustomField>({
  label: { type: String, required: true, trim: true },
  type: { type: String, enum: ['choice', 'text', 'number'], required: true },
  required: { type: Boolean, default: false },
  options: {
    type: [
      new Schema<ICustomFieldOption>(
        {
          label: { type: String, required: true, trim: true },
          price: { type: Number, default: 0, min: 0 },
        },
        { _id: false },
      ),
    ],
    default: [],
  },
  maxLength: { type: Number, min: 1 },
  min: { type: Number },
  max: { type: Number },
  price: { type: Number, default: 0, min: 0 },
  placeholder: { type: String, trim: true },
});

const attributeSchema = new Schema<IProductAttribute>(
  {
    filter: { type: Schema.Types.ObjectId, ref: 'ProductFilter', required: true },
    values: { type: [String], default: [] },
  },
  { _id: false }
);

const productSchema = new Schema<IProduct>(
  {
    tenant: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true },
    kind: { type: String, enum: ['product', 'service'], default: 'product' },
    pricingMode: { type: String, enum: ['fixed', 'quoted'], default: 'fixed' },
    name: { type: String, required: true, trim: true },
    description: { type: String },
    price: { type: Number, required: true, min: 0 },
    images: { type: [String], default: [] },
    category: { type: String },
    attributes: { type: [attributeSchema], default: [] },
    variants: { type: [variantSchema], default: [] },
    // Con `_id`: el pedido manda los valores por campo y el id no cambia si se renombra.
    customFields: { type: [customFieldSchema], default: [] },
    variantFilter: { type: Schema.Types.ObjectId, ref: 'ProductFilter' },
    preparationDays: { type: Number, default: 0, min: 0 },
    requiresAdvance: { type: Boolean, default: false },
    advanceType: { type: String, enum: ['fixed', 'percent'], default: 'percent' },
    advanceValue: { type: Number, default: 50, min: 0 },
    stock: { type: Number },
    trackStock: { type: Boolean, default: false },
    lowStockThreshold: { type: Number, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

productSchema.index({ tenant: 1, name: 1 });

export const Product = model<IProduct>('Product', productSchema);
