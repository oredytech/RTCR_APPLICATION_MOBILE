REVOKE ALL ON FUNCTION public.delete_expired_chat_messages() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_expired_chat_messages() TO postgres;