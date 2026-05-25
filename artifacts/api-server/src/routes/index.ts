import { Router, type IRouter } from "express";
import healthRouter from "./health";
import tasksRouter from "./tasks";
import reportsRouter from "./reports";

const router: IRouter = Router();

router.use(healthRouter);
router.use(tasksRouter);
router.use(reportsRouter);

export default router;
