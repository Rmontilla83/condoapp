-- 079 · Días de espera entre reservas y grupo compartido de políticas
--
-- Permite exigir un descanso mínimo de N días entre reservas de la misma
-- unidad/residente (ej. 5 días en las parrilleras) y compartir los límites
-- (reservas/semana y espera) entre áreas hermanas como Parrillera 1 y 2.
ALTER TABLE common_areas
  ADD COLUMN IF NOT EXISTS cooldown_days INTEGER CHECK (cooldown_days IS NULL OR cooldown_days >= 0),
  ADD COLUMN IF NOT EXISTS policy_group TEXT;

COMMENT ON COLUMN common_areas.cooldown_days IS
  'Días de espera obligatorios entre reservas de la misma unidad/residente. NULL o 0 = sin espera.';
COMMENT ON COLUMN common_areas.policy_group IS
  'Clave opcional para compartir límites entre áreas hermanas (ej. parrillera).';
