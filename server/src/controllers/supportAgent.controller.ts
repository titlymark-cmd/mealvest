import { Response, NextFunction } from "express";
import { z } from "zod";
import { AuthedRequest } from "../middleware/auth";
import { ApiError } from "../middleware/errorHandler";
import {
  CreateSupportAgentInput,
  createSupportAgentSchema,
  UpdateSupportAgentInput,
  updateSupportAgentSchema,
} from "../schemas/supportAgentSchemas";
import * as supportAgentService from "../services/supportAgentService";

/** Admin management of support_agent accounts (see server/src/routes/admin.routes.ts). */

function validationError(err: z.ZodError): ApiError {
  return new ApiError(400, "VALIDATION_ERROR", err.issues[0]?.message || "Invalid input.");
}

export async function listSupportAgents(_req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    res.status(200).json({ agents: await supportAgentService.listSupportAgents() });
  } catch (err) {
    next(err);
  }
}

export async function createSupportAgent(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const input = createSupportAgentSchema.safeParse(req.body);
    if (!input.success) throw validationError(input.error);
    const agent = await supportAgentService.createSupportAgent(input.data as CreateSupportAgentInput);
    res.status(201).json({ agent });
  } catch (err) {
    next(err);
  }
}

export async function updateSupportAgent(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const agentId = z.string().uuid("Invalid agent id.").safeParse(req.params.agentId);
    if (!agentId.success) throw validationError(agentId.error);
    const input = updateSupportAgentSchema.safeParse(req.body);
    if (!input.success) throw validationError(input.error);
    const agent = await supportAgentService.updateSupportAgent(agentId.data, input.data as UpdateSupportAgentInput);
    res.status(200).json({ agent });
  } catch (err) {
    next(err);
  }
}
