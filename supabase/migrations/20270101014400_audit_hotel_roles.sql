CREATE TRIGGER hotel_roles_audit_admin_change
AFTER INSERT OR UPDATE OR DELETE ON public.hotel_roles
FOR EACH ROW
EXECUTE FUNCTION private.audit_platform_admin_change();
