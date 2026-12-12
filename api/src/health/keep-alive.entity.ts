import { Column, Entity, PrimaryColumn } from "typeorm";

/**
 * Latido del keep-alive: una sola fila (id = 1) que /health actualiza en cada ping.
 *
 * Por qué una escritura y no solo `SELECT 1`: Supabase pausa los proyectos Free con poca
 * "actividad de usuario" en 7 días. Hasta diciembre 2026 /health hacía `SELECT 1` y aun así
 * Supabase pausó la base. Un UPDATE real sobre una tabla propia es la señal más clara de uso.
 */
@Entity("keep_alive")
export class KeepAliveEntity {
  /** Siempre 1: la tabla guarda una sola fila, así nunca crece. */
  @PrimaryColumn({ type: "integer" }) id: number;
  /** Último ping que llegó a la base. Útil para ver en Supabase si el keep-alive corre. */
  // Sin "type": TypeORM usa timestamp en Postgres y datetime en SQLite (tests y local).
  @Column() pingedAt: Date;
}
