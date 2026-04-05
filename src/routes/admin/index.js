import { Router } from 'express';
import usersRouter from './users.js';
import videosRouter from './videos.js';
import otherRouter from './other.js';
import viewerRouter from './viewer.js';

const router = Router();

router.use('/', otherRouter);
router.use('/users', usersRouter);
router.use('/videos', videosRouter);
router.use('/viewer', viewerRouter);

export default router;
