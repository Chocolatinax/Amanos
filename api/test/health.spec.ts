import "reflect-metadata";
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import { getRepositoryToken } from "@nestjs/typeorm";
import request from "supertest";
import { DataSource } from "typeorm";
import { AppModule } from "../src/app.module";
import { setup } from "../src/setup";
import { KeepAliveEntity } from "../src/health/keep-alive.entity";
import { DatabaseUnavailableError, HEARTBEAT_ID, HealthService, withTimeout } from "../src/health/health.service";

// --- Unidad: HealthService sin Nest ni base, con un repositorio falso ---
describe("HealthService", () => {
  const fixed = new Date("2026-12-12T21:00:00Z");
  const clock = () => fixed;

  it("escribe el latido en la fila única y devuelve ok", async () => {
    const repo = { upsert: jest.fn().mockResolvedValue(undefined) };
    const report = await new HealthService(repo as any, clock).check();
    expect(repo.upsert).toHaveBeenCalledWith({ id: HEARTBEAT_ID, pingedAt: fixed }, ["id"]);
    expect(report).toEqual({ status: "ok", db: "ok", pingedAt: fixed.toISOString() });
  });

  it("traduce cualquier fallo de la base a DatabaseUnavailableError", async () => {
    const repo = { upsert: jest.fn().mockRejectedValue(new Error("tenant/user not found")) };
    await expect(new HealthService(repo as any, clock).check()).rejects.toBeInstanceOf(DatabaseUnavailableError);
  });
});

describe("withTimeout", () => {
  it("rechaza si la promesa se cuelga más que el límite", async () => {
    await expect(withTimeout(new Promise(() => {}), 20)).rejects.toThrow("timeout de 20 ms");
  });
  it("deja pasar el resultado si llega a tiempo", async () => {
    await expect(withTimeout(Promise.resolve("listo"), 1000)).resolves.toBe("listo");
  });
});

// --- Integración: la API completa con SQLite en memoria ---
describe("GET /health", () => {
  let app: INestApplication; let http: any;
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication(); setup(app, false); await app.init(); http = app.getHttpServer();
  });
  afterAll(() => app.close());

  it("responde 200 y mantiene una sola fila de latido aunque se llame muchas veces", async () => {
    const first = (await request(http).get("/health").expect(200)).body;
    expect(first).toMatchObject({ status: "ok", db: "ok" });
    await new Promise(r => setTimeout(r, 5));
    const second = (await request(http).get("/health").expect(200)).body;
    expect(new Date(second.pingedAt).getTime()).toBeGreaterThan(new Date(first.pingedAt).getTime());

    const rows = await app.get(DataSource).getRepository(KeepAliveEntity).find();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(HEARTBEAT_ID);
  });
});

describe("GET /health con la base caída", () => {
  let app: INestApplication;
  beforeAll(async () => {
    // Simula Supabase pausado: el repositorio del latido falla en cada escritura.
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getRepositoryToken(KeepAliveEntity))
      .useValue({ upsert: jest.fn().mockRejectedValue(new Error("tenant/user postgres not found")) })
      .compile();
    app = mod.createNestApplication(); setup(app, false); await app.init();
  });
  afterAll(() => app.close());

  it("responde 503 para que el workflow falle y GitHub avise", async () => {
    const res = await request(app.getHttpServer()).get("/health").expect(503);
    expect(res.body).toMatchObject({ status: "error", db: "down" });
  });
});
