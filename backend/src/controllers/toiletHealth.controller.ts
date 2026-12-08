import { NextFunction, Request, Response } from 'express';
import * as toiletHealthService from '../services/toiletHealth.service';
import { AppError } from '../utils/AppError';
import { HealthBatchQuery, toiletIdSchema } from '../validators/toiletHealth.validators';

// GET /api/toilets/:id/health — public, like the toilet itself.
export async function getOne(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = toiletIdSchema.safeParse(req.params.id);
    if (!parsed.success) {
      throw new AppError('Invalid toilet id', 400);
    }

    const result = await toiletHealthService.getToiletHealth(parsed.data);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

// GET /api/toilets/health?ids=a,b,c — public, summaries only.
export async function getBatch(req: Request, res: Response, next: NextFunction) {
  try {
    const { ids } = req.validatedQuery as HealthBatchQuery;
    const results = await toiletHealthService.getToiletHealthSummaries(ids);
    res.status(200).json({ count: Object.keys(results).length, results });
  } catch (err) {
    next(err);
  }
}
