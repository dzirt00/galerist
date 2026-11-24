CREATE FUNCTION public.get_games(p_user_id uuid, p_game_id uuid DEFAULT NULL)
  RETURNS jsonb
  LANGUAGE sql
  STABLE
  SECURITY INVOKER SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', g.id,
    'seat_count', g.seat_count,
    'occupiedSeatCount', (SELECT count(*) FROM public.game_players WHERE game_id = g.id),
    'hasPassword', EXISTS (SELECT 1 FROM public.game_passwords WHERE game_id = g.id),
    'turnDurationMinutes', g.turn_duration_minutes,
    'display_name', owner.display_name
  )
  FROM public.game_players AS gp
  JOIN public.games AS g ON g.id = gp.game_id
  JOIN public.profiles AS owner ON owner.id = g.creator_id
  WHERE gp.user_id = p_user_id
    AND g.status = 'OPEN_LOBBY'
  ORDER BY (g.id = p_game_id) DESC NULLS LAST, (g.creator_id = p_user_id) DESC, g.id
  LIMIT 1;
$$;
REVOKE EXECUTE ON FUNCTION public.get_games(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_games(uuid, uuid) TO service_role;
