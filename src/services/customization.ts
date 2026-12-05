import type { IOrderCustomization } from '../models/Order';
import type { CustomFieldType, IProductCustomField } from '../models/Product';
import { ApiError } from '../utils/ApiError';

/** Lo que llega del navegador o de una web externa: el valor de cada campo por su id. */
export type CustomizationInput = Record<string, unknown> | undefined | null;

const MAX_FIELDS = 10;
const MAX_OPTIONS = 30;
const MAX_TEXT = 200;

/**
 * Valida lo que el cliente completó contra los campos del producto y calcula
 * cuánto suma al precio.
 *
 * Es el único lugar que lo hace: tienda, web externa, campaña, link de pedido,
 * punto de venta y pedido manual pasan por aquí, así ninguno acepta un campo
 * obligatorio vacío ni cobra distinto que los otros.
 */
export function resolveCustomizations(
  product: { name: string; customFields?: IProductCustomField[] },
  input: CustomizationInput,
): { customizations: IOrderCustomization[]; extra: number } {
  const fields = product.customFields ?? [];
  const values = input && typeof input === 'object' ? input : {};
  const customizations: IOrderCustomization[] = [];
  let extra = 0;

  for (const field of fields) {
    const raw = values[String(field._id)];
    const value = raw === undefined || raw === null ? '' : String(raw).trim();

    if (!value) {
      if (field.required) {
        throw ApiError.badRequest(`Completa "${field.label}" de "${product.name}"`);
      }
      continue;
    }

    if (field.type === 'choice') {
      const option = field.options.find((o) => o.label === value);
      if (!option) {
        throw ApiError.badRequest(`"${value}" no es una opción de "${field.label}" en "${product.name}"`);
      }
      extra += option.price ?? 0;
    } else if (field.type === 'number') {
      const n = Number(value.replace(',', '.'));
      if (!Number.isFinite(n)) {
        throw ApiError.badRequest(`"${field.label}" de "${product.name}" debe ser un número`);
      }
      if (field.min !== undefined && field.min !== null && n < field.min) {
        throw ApiError.badRequest(`"${field.label}" de "${product.name}" va desde ${field.min}`);
      }
      if (field.max !== undefined && field.max !== null && n > field.max) {
        throw ApiError.badRequest(`"${field.label}" de "${product.name}" va hasta ${field.max}`);
      }
      extra += field.price ?? 0;
    } else {
      const limit = Math.min(field.maxLength ?? MAX_TEXT, MAX_TEXT);
      if (value.length > limit) {
        throw ApiError.badRequest(`"${field.label}" de "${product.name}" admite hasta ${limit} caracteres`);
      }
      extra += field.price ?? 0;
    }

    customizations.push({ label: field.label, value });
  }

  return { customizations, extra: Math.round(extra * 100) / 100 };
}

/** Las líneas de un pedido que tienen personalización, en una sola línea de texto. */
export function customizationSummary(customizations?: IOrderCustomization[]): string {
  return (customizations ?? []).map((c) => `${c.label}: ${c.value}`).join(' · ');
}

const TYPES: CustomFieldType[] = ['choice', 'text', 'number'];

function money(raw: unknown): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

function optionalNumber(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Limpia los campos que manda el formulario del producto.
 *
 * Conserva el `_id` de los campos que ya existían: los carritos abiertos y las
 * webs externas mandan los valores por ese id, y no debe cambiar al editar.
 */
export function sanitizeCustomFields(raw: unknown): Partial<IProductCustomField>[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw ApiError.badRequest('customFields must be a list');
  if (raw.length > MAX_FIELDS) {
    throw ApiError.badRequest(`Un producto admite hasta ${MAX_FIELDS} campos personalizables`);
  }

  const seen = new Set<string>();
  return raw.map((item) => {
    const f = (item ?? {}) as Record<string, unknown>;
    const label = String(f.label ?? '').trim();
    if (!label) throw ApiError.badRequest('Cada campo personalizable necesita un nombre');
    if (seen.has(label.toLowerCase())) {
      throw ApiError.badRequest(`Hay dos campos llamados "${label}"`);
    }
    seen.add(label.toLowerCase());

    const type = TYPES.includes(f.type as CustomFieldType) ? (f.type as CustomFieldType) : 'text';
    const field: Partial<IProductCustomField> = {
      label,
      type,
      required: Boolean(f.required),
      options: [],
      price: 0,
      placeholder: String(f.placeholder ?? '').trim() || undefined,
    };
    if (typeof f._id === 'string' && /^[a-f0-9]{24}$/.test(f._id)) {
      (field as Record<string, unknown>)._id = f._id;
    }

    if (type === 'choice') {
      const options = Array.isArray(f.options) ? f.options : [];
      const labels = new Set<string>();
      field.options = options
        .map((o) => {
          const opt = (o ?? {}) as Record<string, unknown>;
          return { label: String(opt.label ?? '').trim(), price: money(opt.price) };
        })
        .filter((o) => o.label && !labels.has(o.label) && labels.add(o.label))
        .slice(0, MAX_OPTIONS);
      if (!field.options.length) {
        throw ApiError.badRequest(`"${label}" necesita al menos una opción para elegir`);
      }
    } else if (type === 'number') {
      field.min = optionalNumber(f.min);
      field.max = optionalNumber(f.max);
      if (field.min !== undefined && field.max !== undefined && field.min > field.max) {
        throw ApiError.badRequest(`En "${label}", el mínimo es mayor que el máximo`);
      }
      field.price = money(f.price);
    } else {
      const max = optionalNumber(f.maxLength);
      field.maxLength = max && max > 0 ? Math.min(Math.floor(max), MAX_TEXT) : undefined;
      field.price = money(f.price);
    }

    return field;
  });
}
