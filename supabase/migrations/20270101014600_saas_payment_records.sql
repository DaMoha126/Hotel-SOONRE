CREATE TABLE IF NOT EXISTS public.saas_payment_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES public.hotel_subscriptions(id) ON DELETE SET NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'XOF' CHECK (currency ~ '^[A-Z]{3}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed','refunded','void')),
  payment_method text NOT NULL DEFAULT 'manual' CHECK (payment_method IN ('manual','cash','bank_transfer','mobile_money','card','other')),
  reference text NOT NULL DEFAULT '',
  due_at date,
  paid_at timestamptz,
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS saas_payment_records_hotel_created_idx
  ON public.saas_payment_records (hotel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS saas_payment_records_status_due_idx
  ON public.saas_payment_records (status, due_at);
CREATE INDEX IF NOT EXISTS saas_payment_records_subscription_id_idx
  ON public.saas_payment_records (subscription_id);
CREATE INDEX IF NOT EXISTS saas_payment_records_created_by_idx
  ON public.saas_payment_records (created_by);
CREATE INDEX IF NOT EXISTS saas_payment_records_updated_by_idx
  ON public.saas_payment_records (updated_by);

ALTER TABLE public.saas_payment_records ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.saas_payment_records TO authenticated;

DROP POLICY IF EXISTS saas_payment_records_super_admin_all ON public.saas_payment_records;
CREATE POLICY saas_payment_records_super_admin_all
  ON public.saas_payment_records
  FOR ALL
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP TRIGGER IF EXISTS saas_payment_records_audit_admin_change ON public.saas_payment_records;
CREATE TRIGGER saas_payment_records_audit_admin_change
  AFTER INSERT OR UPDATE OR DELETE ON public.saas_payment_records
  FOR EACH ROW
  EXECUTE FUNCTION private.audit_platform_admin_change();

COMMENT ON TABLE public.saas_payment_records IS
  'Administrative record of manually confirmed SaaS payments. Does not process or initiate payments.';
