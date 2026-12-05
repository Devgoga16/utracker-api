import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/ApiError';
import { Order } from '../models/Order';
import { Tenant } from '../models/Tenant';
import { PURCHASE_TAGS, Review } from '../models/Review';
import { notifyOwnerLowReview, sessionForTenant } from '../services/whatsapp';

/** Se califica la compra apenas se hace: pasado este plazo, ya no es esa experiencia. */
const PURCHASE_WINDOW_HOURS = 72;
/** Desde aquí se le avisa al dueño: es lo que todavía se puede arreglar. */
const LOW_SCORE = 3;

function parseScore(raw: unknown, label: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 5) {
    throw ApiError.badRequest(`Califica ${label} de 1 a 5 estrellas`);
  }
  return n;
}

/**
 * POST /reviews/purchase — público.
 *
 * El cliente califica cómo fue comprar y la tienda, en la pantalla de «pedido
 * confirmado». El código de seguimiento es la llave: solo lo tiene quien
 * compró, y vale una sola vez.
 */
export const submitPurchaseReview = asyncHandler(async (req: Request, res: Response) => {
  const { trackingToken, experience, store, tags, comment } = req.body as {
    trackingToken?: string;
    experience?: number;
    store?: number;
    tags?: unknown;
    comment?: string;
  };
  if (!trackingToken) throw ApiError.badRequest('Falta el pedido a calificar');

  const order = await Order.findOne({ trackingToken: String(trackingToken) })
    .select('tenant customer createdAt')
    .populate<{ customer: { name?: string } | null }>('customer', 'name')
    .lean();
  if (!order) throw ApiError.notFound('No encontramos esta compra');

  if (Date.now() - new Date(order.createdAt).getTime() > PURCHASE_WINDOW_HOURS * 3_600_000) {
    throw ApiError.badRequest('Esta compra ya no se puede calificar');
  }

  const allowed = new Set<string>(PURCHASE_TAGS);
  const cleanTags = Array.isArray(tags)
    ? [...new Set(tags.map(String).filter((t) => allowed.has(t)))]
    : [];

  const exists = await Review.exists({ order: order._id, stage: 'purchase' });
  if (exists) throw ApiError.conflict('Ya calificaste esta compra. ¡Gracias!');

  const review = await Review.create({
    tenant: order.tenant,
    order: order._id,
    stage: 'purchase',
    experience: parseScore(experience, 'cómo fue comprar'),
    store: parseScore(store, 'la tienda'),
    tags: cleanTags,
    comment: comment?.trim().slice(0, 500) || undefined,
    customerName: order.customer?.name?.trim() || 'Cliente',
  });

  // Una calificación baja se avisa al momento: todavía se puede llamar al cliente.
  if (review.experience <= LOW_SCORE || review.store <= LOW_SCORE) {
    const tenant = await Tenant.findById(order.tenant).select('phone').lean();
    if (tenant?.phone) {
      notifyOwnerLowReview({
        ownerPhone: tenant.phone,
        customerName: review.customerName,
        experience: review.experience,
        store: review.store,
        comment: review.comment,
        session: await sessionForTenant(order.tenant),
      });
    }
  }

  res.status(201).json({ ok: true });
});

const round1 = (n: number) => Math.round(n * 10) / 10;

/** GET /reviews — las calificaciones del negocio, con promedios y conteos. */
export const listReviews = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.auth!.tenantId!;

  const reviews = await Review.find({ tenant: tenantId })
    .sort({ createdAt: -1 })
    .limit(500)
    .populate('order', 'trackingToken totalAmount')
    .lean();

  const count = reviews.length;
  const avg = (key: 'experience' | 'store') =>
    count ? round1(reviews.reduce((s, r) => s + r[key], 0) / count) : 0;

  // Cuántas hay de cada estrella, para la tienda: es la que el cliente ve.
  const distribution = [5, 4, 3, 2, 1].map((stars) => ({
    stars,
    count: reviews.filter((r) => r.store === stars).length,
  }));
  const tagCounts = PURCHASE_TAGS.map((tag) => ({
    tag,
    count: reviews.filter((r) => r.tags.includes(tag)).length,
  })).filter((t) => t.count > 0);

  res.json({
    summary: { count, experience: avg('experience'), store: avg('store'), distribution, tags: tagCounts },
    reviews,
  });
});
