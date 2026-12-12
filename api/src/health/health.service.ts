import { Inject, Injectable, Optional } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { KeepAliveEntity } from "./keep-alive.entity";

export type HealthReport = { status: "ok"; db: "ok"; pingedAt: string };

/** Token opcional para inyectar otro reloj (solo lo usan los tests). */
export const HEALTH_CLOCK = Symbol("HEALTH_CLOCK");
/** Id fijo de la única fila de latido. */
export const HEARTBEAT_ID = 1;
/** Si la base no responde en este tiempo la damos por caída (Supabase pausado o red). */
export const DB_TIMEOUT_MS = Number(process.env.HEALTH_DB_TIMEOUT_MS) || 10_000;

/** Error de dominio: la base no respondió. El controlador lo traduce a HTTP 503. */
export class DatabaseUnavailableError extends Error {
  constructor(cause: unknown) {
    super(`La base de datos no respondió: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

/**
 * Responsabilidad única: comprobar que la base responde dejando un latido.
 * No sabe nada de HTTP (eso es del controlador), así se testea sin levantar Nest.
 */
@Injectable()
export class HealthService {
  constructor(
    @InjectRepository(KeepAliveEntity) private readonly heartbeats: Repository<KeepAliveEntity>,
    /** Reloj inyectable para que los tests no dependan de la hora real. Sin proveedor, usa la hora real. */
    @Optional() @Inject(HEALTH_CLOCK) private readonly now: () => Date = () => new Date(),
  ) {}

  async check(): Promise<HealthReport> {
    const pingedAt = this.now();
    try {
      // upsert = INSERT ... ON CONFLICT (id) DO UPDATE: la primera vez crea la fila, después la actualiza.
      await withTimeout(this.heartbeats.upsert({ id: HEARTBEAT_ID, pingedAt }, ["id"]), DB_TIMEOUT_MS);
    } catch (err) {
      throw new DatabaseUnavailableError(err);
    }
    return { status: "ok", db: "ok", pingedAt: pingedAt.toISOString() };
  }
}

/** Corta una promesa colgada: sin esto, con la base caída el ping espera hasta que curl se rinde. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timeout de ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
