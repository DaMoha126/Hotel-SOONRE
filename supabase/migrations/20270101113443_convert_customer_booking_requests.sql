-- Initial additive reservation link column; remaining conversion metadata and RPC follow in the next migration.
ALTER TABLE public.hotel_booking_requests
  ADD COLUMN IF NOT EXISTS reservation_id text REFERENCES public.reservations(id) ON DELETE SET NULL;
