import { Router } from 'express';
import { Role } from '@prisma/client';
import * as toiletController from '../controllers/toilet.controller';
import * as toiletHealthController from '../controllers/toiletHealth.controller';
import { authenticate } from '../middleware/authenticate';
import { authorize } from '../middleware/authorize';
import { validate, validateQuery } from '../middleware/validate';
import {
  createToiletSchema,
  listToiletsQuerySchema,
  nearbyToiletsQuerySchema,
  updateToiletSchema,
} from '../validators/toilet.validators';
import { healthBatchQuerySchema } from '../validators/toiletHealth.validators';

const router = Router();

// Public — no authentication required.
// /nearby is registered before /:id so "nearby" is never captured as an :id param.
router.get('/nearby', validateQuery(nearbyToiletsQuerySchema), toiletController.nearby);
router.get('/', validateQuery(listToiletsQuerySchema), toiletController.list);
// Module 9: health scores. /health (batch) must also be registered before /:id,
// for the same reason as /nearby. /:id/health has two path segments so it can
// never collide with /:id.
router.get('/health', validateQuery(healthBatchQuerySchema), toiletHealthController.getBatch);
router.get('/:id/health', toiletHealthController.getOne);
router.get('/:id', toiletController.getById);

// Admin-only writes.
router.post(
  '/',
  authenticate,
  authorize(Role.ADMIN),
  validate(createToiletSchema),
  toiletController.create
);
router.put(
  '/:id',
  authenticate,
  authorize(Role.ADMIN),
  validate(updateToiletSchema),
  toiletController.update
);
router.delete('/:id', authenticate, authorize(Role.ADMIN), toiletController.remove);

export default router;
