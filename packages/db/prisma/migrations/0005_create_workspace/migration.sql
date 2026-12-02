-- Softema Hub: agency administrators create client workspaces in the app.
-- Hand-written, no table changes. Like the membership functions of 0002, the application role gets no INSERT on
-- hub.workspace: the only way in is this SECURITY DEFINER function, which checks the caller in the database, so a bug
-- or a missing check in the API cannot create a workspace for someone else.
--
-- Returns a status instead of raising, so the API can answer precisely:
--   forbidden     the user in the context does not administer the agency (or there is no user)
--   invalid_name  shorter than 2 or longer than 80 characters after collapsing whitespace, or control characters
--   duplicate     the agency already has a workspace with that name, ignoring case and extra whitespace
--   ok            with the new id and the stored name

CREATE FUNCTION hub.create_workspace(p_agency uuid, p_name text) RETURNS jsonb
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
  DECLARE
    me text := hub.current_user_id();
    clean text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
    new_id uuid;
  BEGIN
    IF me IS NULL OR NOT EXISTS (SELECT 1 FROM hub.agency_membership a WHERE a.agency_id = p_agency AND a.user_id = me) THEN
      RETURN jsonb_build_object('status', 'forbidden');
    END IF;
    IF char_length(clean) < 2 OR char_length(clean) > 80 OR clean ~ '[[:cntrl:]]' THEN
      RETURN jsonb_build_object('status', 'invalid_name');
    END IF;
    -- One creation per agency at a time: two identical requests cannot both pass the duplicate check.
    PERFORM pg_advisory_xact_lock(hashtextextended('hub.create_workspace:' || p_agency::text, 0));
    IF EXISTS (SELECT 1 FROM hub.workspace w
                WHERE w.agency_id = p_agency AND lower(regexp_replace(btrim(w.name), '\s+', ' ', 'g')) = lower(clean)) THEN
      RETURN jsonb_build_object('status', 'duplicate');
    END IF;
    -- kind defaults to 'client'; agency administrators reach it through agency_membership, nobody else until invited.
    INSERT INTO hub.workspace (agency_id, name) VALUES (p_agency, clean) RETURNING id INTO new_id;
    RETURN jsonb_build_object('status', 'ok', 'id', new_id, 'name', clean);
  END
  $$;

REVOKE ALL ON FUNCTION hub.create_workspace(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hub.create_workspace(uuid, text) TO hub_app;
