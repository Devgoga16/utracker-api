import { Router } from 'express';
import { requireAuth, requireRole, requireTenant } from '../middleware/auth';
import { listReviews, submitPurchaseReview } from '../controllers/review.controller';

export const reviewRoutes = Router();

// Público: lo manda el cliente desde la pantalla de pedido confirmado.
reviewRoutes.post('/purchase', submitPurchaseReview);
reviewRoutes.get('/', requireAuth, requireTenant, requireRole('owner', 'admin'), listReviews);
