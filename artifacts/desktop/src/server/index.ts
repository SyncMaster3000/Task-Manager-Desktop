import express from "express";
import path from "path";
import tasksRouter from "./routes/tasks";
import reportsRouter from "./routes/reports";
import categoriesRouter from "./routes/categories";

export function createApp(frontendPath: string) {
  const app = express();
  app.use(express.json());

  app.use("/api", tasksRouter);
  app.use("/api", reportsRouter);
  app.use("/api", categoriesRouter);

  app.use(express.static(frontendPath));

  app.get("*splat", (_req, res) => {
    res.sendFile(path.join(frontendPath, "index.html"));
  });

  return app;
}
