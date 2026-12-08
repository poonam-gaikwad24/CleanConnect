import { Router } from 'express';
import { Role } from '@prisma/client';
import * as dashboardController from '../controllers/dashboard.controller';
import { authenticate } from '../middleware/authenticate';
import { authorize } from '../middleware/authorize';

const router = Router();

// ADMIN-only, same pattern as staff.routes.ts — no public or STAFF access.
router.use(authenticate, authorize(Role.ADMIN));

router.get('/', dashboardController.summary);

export default router;
