CREATE OR REPLACE FUNCTION private.provision_hotel_modules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.hotel_modules (hotel_id, module_key, enabled, settings)
  VALUES
    (NEW.id, 'dashboard', true, '{}'::jsonb),
    (NEW.id, 'messagerie', true, '{}'::jsonb),
    (NEW.id, 'analyses', true, '{}'::jsonb),
    (NEW.id, 'reservations', true, '{}'::jsonb),
    (NEW.id, 'chambres', true, '{}'::jsonb),
    (NEW.id, 'clients', true, '{}'::jsonb),
    (NEW.id, 'restauration', true, '{}'::jsonb),
    (NEW.id, 'salles', true, '{}'::jsonb),
    (NEW.id, 'magasins', true, '{}'::jsonb),
    (NEW.id, 'stock', true, '{}'::jsonb),
    (NEW.id, 'factures', true, '{}'::jsonb),
    (NEW.id, 'caisse', true, '{}'::jsonb),
    (NEW.id, 'depenses', true, '{}'::jsonb),
    (NEW.id, 'comptabilite', true, '{}'::jsonb),
    (NEW.id, 'personnel', true, '{}'::jsonb),
    (NEW.id, 'pointage', true, '{}'::jsonb),
    (NEW.id, 'paie', true, '{}'::jsonb),
    (NEW.id, 'rapports', true, '{}'::jsonb),
    (NEW.id, 'audit', true, '{}'::jsonb),
    (NEW.id, 'parametres', true, '{}'::jsonb)
  ON CONFLICT (hotel_id, module_key) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.provision_hotel_modules() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS hotels_provision_modules ON public.hotels;
CREATE TRIGGER hotels_provision_modules
AFTER INSERT ON public.hotels
FOR EACH ROW
EXECUTE FUNCTION private.provision_hotel_modules();

INSERT INTO public.hotel_modules (hotel_id, module_key, enabled, settings)
SELECT h.id, m.module_key, true, '{}'::jsonb
FROM public.hotels AS h
CROSS JOIN (
  VALUES
    ('dashboard'),
    ('messagerie'),
    ('analyses'),
    ('reservations'),
    ('chambres'),
    ('clients'),
    ('restauration'),
    ('salles'),
    ('magasins'),
    ('stock'),
    ('factures'),
    ('caisse'),
    ('depenses'),
    ('comptabilite'),
    ('personnel'),
    ('pointage'),
    ('paie'),
    ('rapports'),
    ('audit'),
    ('parametres')
) AS m(module_key)
ON CONFLICT (hotel_id, module_key) DO NOTHING;
