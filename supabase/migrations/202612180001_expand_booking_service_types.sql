-- Expand accepted booking service types for the unified Inovy's.id catalog.
-- Apply this migration to the existing Supabase project: inovys-id.

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_service_type_check;

ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_service_type_check
  CHECK (
    service_type IN (
      'Seserahan',
      'Mahar',
      'Seserahan & Mahar',
      'Buket',
      'Craft',
      'Skripsi & Jurnal'
    )
  );
