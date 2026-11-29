import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-game-server-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });
const clean = (v: unknown, max = 80) => String(v ?? "").trim().slice(0, max);
const allowedModes = ["Solo", "Duo", "Squad"];
const allowedMaps = ["ZONE_ISLAND", "DUST_LAND", "FROST_PEAK", "NEON_CITY", "DARK_JUNGLE", "WILD_JUNGLE"];
const allowedQueues = ["CASUAL", "RANKED"];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !serviceKey) return reply({ error: "backend_not_configured" }, 503);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: "invalid_json" }, 400); }
  const action = clean(body.action, 40);
  const serverActions = ["server_heartbeat", "server_claim", "economy_reward"];
  let userId = "";
  if (serverActions.includes(action)) {
    const expected = Deno.env.get("LAST_ZONE_SERVER_SECRET") ?? "";
    const supplied = req.headers.get("x-game-server-key") ?? "";
    if (!expected || supplied.length < 32 || supplied !== expected) {
      return reply({ error: "server_auth_not_configured_or_invalid" }, 401);
    }
  } else {
    const auth = req.headers.get("Authorization") ?? "";
    const token = auth.replace(/^Bearer\s+/i, "");
    if (!token || token === auth) return reply({ error: "authentication_required" }, 401);
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data.user) return reply({ error: "invalid_session" }, 401);
    userId = data.user.id;
  }

  try {
    if (action === "discover_servers") {
      const region = clean(body.region || "ap-southeast-2", 32);
      const queue = clean(body.queue_mode || "CASUAL", 8);
      const mode = clean(body.game_mode || "Squad", 8);
      if (!allowedQueues.includes(queue) || !allowedModes.includes(mode)) return reply({ error: "invalid_queue" }, 400);
      const { data, error } = await admin.from("game_servers")
        .select("server_id,region,host,port,queue_mode,game_mode,map_id,current_players,max_players,last_heartbeat")
        .eq("region", region).eq("queue_mode", queue).eq("game_mode", mode).eq("status", "online")
        .gt("last_heartbeat", new Date(Date.now() - 90000).toISOString())
        .order("current_players", { ascending: true }).limit(20);
      if (error) throw error;
      return reply({ servers: data ?? [] });
    }

    if (action === "queue_join") {
      const queue = clean(body.queue_mode || "CASUAL", 8);
      const mode = clean(body.game_mode || "Squad", 8);
      const map = clean(body.map_id || "ZONE_ISLAND", 24);
      const region = clean(body.region || "ap-southeast-2", 32);
      if (!allowedQueues.includes(queue) || !allowedModes.includes(mode) || !allowedMaps.includes(map)) return reply({ error: "invalid_queue" }, 400);
      const { data: member } = await admin.from("game_party_members").select("party_id,member_role").eq("user_id", userId).maybeSingle();
      let partyId: string | null = null;
      if (member?.party_id) {
        if (member.member_role !== "leader") return reply({ error: "party_leader_must_queue" }, 409);
        partyId = member.party_id;
        const { count, error: countError } = await admin.from("game_party_members").select("*", { count: "exact", head: true }).eq("party_id", partyId);
        if (countError) throw countError;
        if ((count ?? 1) > (mode === "Solo" ? 1 : mode === "Duo" ? 2 : 4)) return reply({ error: "party_too_large_for_queue" }, 409);
      }
      const { data: existing } = await admin.from("game_matchmaking_tickets").select("*").eq("leader_id", userId).in("status", ["waiting", "matched"]).maybeSingle();
      if (existing) return reply({ ticket: existing });
      const { data, error } = await admin.from("game_matchmaking_tickets")
        .insert({ leader_id: userId, party_id: partyId, region, queue_mode: queue, game_mode: mode, map_id: map })
        .select("*").single();
      if (error) throw error;
      return reply({ ticket: data, message: "queued_waiting_for_real_dedicated_server" }, 201);
    }

    if (action === "queue_status") {
      const { data, error } = await admin.from("game_matchmaking_tickets").select("id,party_id,region,queue_mode,game_mode,map_id,status,server_id,created_at,matched_at")
        .eq("leader_id", userId).in("status", ["waiting", "matched"]).maybeSingle();
      if (error) throw error;
      if (!data) return reply({ ticket: null });
      let server = null;
      if (data.server_id) {
        const result = await admin.from("game_servers").select("server_id,host,port,region").eq("server_id", data.server_id).maybeSingle();
        server = result.data;
      }
      return reply({ ticket: data, server });
    }

    if (action === "queue_leave") {
      const { error } = await admin.from("game_matchmaking_tickets").update({ status: "cancelled" })
        .eq("leader_id", userId).in("status", ["waiting", "matched"]);
      if (error) throw error;
      return reply({ ok: true });
    }

    if (action === "party_create") {
      const { data: current } = await admin.from("game_party_members").select("party_id").eq("user_id", userId).maybeSingle();
      if (current) return reply({ error: "already_in_party" }, 409);
      const queue = clean(body.queue_mode || "CASUAL", 8);
      const mode = clean(body.game_mode || "Squad", 8);
      if (!allowedQueues.includes(queue) || !allowedModes.includes(mode)) return reply({ error: "invalid_party_mode" }, 400);
      const { data: party, error } = await admin.from("game_parties").insert({ leader_id: userId, queue_mode: queue, game_mode: mode }).select("*").single();
      if (error) throw error;
      const { error: memberError } = await admin.from("game_party_members").insert({ party_id: party.id, user_id: userId, member_role: "leader" });
      if (memberError) throw memberError;
      return reply({ party }, 201);
    }

    if (action === "party_invite") {
      const partyId = clean(body.party_id, 50);
      const invitee = clean(body.invitee_id, 50);
      if (!partyId || !invitee || invitee === userId) return reply({ error: "invalid_invitee" }, 400);
      const { data: leader } = await admin.from("game_parties").select("id,game_mode").eq("id", partyId).eq("leader_id", userId).maybeSingle();
      if (!leader) return reply({ error: "party_leader_only" }, 403);
      const { count } = await admin.from("game_party_members").select("*", { count: "exact", head: true }).eq("party_id", partyId);
      const max = leader.game_mode === "Duo" ? 2 : leader.game_mode === "Solo" ? 1 : 4;
      if ((count ?? 0) >= max) return reply({ error: "party_full" }, 409);
      const { data: already } = await admin.from("game_party_members").select("user_id").eq("user_id", invitee).maybeSingle();
      if (already) return reply({ error: "invitee_already_in_party" }, 409);
      const { data, error } = await admin.from("game_party_invites").insert({ party_id: partyId, inviter_id: userId, invitee_id: invitee }).select("id,status,expires_at").single();
      if (error) throw error;
      return reply({ invite: data }, 201);
    }

    if (action === "party_accept") {
      const inviteId = clean(body.invite_id, 50);
      const { data: invite } = await admin.from("game_party_invites").select("id,party_id,expires_at,status")
        .eq("id", inviteId).eq("invitee_id", userId).eq("status", "pending").gt("expires_at", new Date().toISOString()).maybeSingle();
      if (!invite) return reply({ error: "invite_not_found_or_expired" }, 404);
      const { data: current } = await admin.from("game_party_members").select("user_id").eq("user_id", userId).maybeSingle();
      if (current) return reply({ error: "already_in_party" }, 409);
      const { data: party } = await admin.from("game_parties").select("id,game_mode").eq("id", invite.party_id).maybeSingle();
      if (!party) return reply({ error: "party_not_found" }, 404);
      const { count } = await admin.from("game_party_members").select("*", { count: "exact", head: true }).eq("party_id", party.id);
      const max = party.game_mode === "Duo" ? 2 : party.game_mode === "Solo" ? 1 : 4;
      if ((count ?? 0) >= max) return reply({ error: "party_full" }, 409);
      const { error: addError } = await admin.from("game_party_members").insert({ party_id: party.id, user_id: userId, member_role: "member" });
      if (addError) throw addError;
      const { error: updateError } = await admin.from("game_party_invites").update({ status: "accepted" }).eq("id", invite.id);
      if (updateError) throw updateError;
      return reply({ ok: true, party_id: party.id });
    }

    if (action === "party_leave") {
      const { data: member } = await admin.from("game_party_members").select("party_id,member_role").eq("user_id", userId).maybeSingle();
      if (!member) return reply({ ok: true });
      if (member.member_role === "leader") {
        const { error } = await admin.from("game_parties").delete().eq("id", member.party_id);
        if (error) throw error;
      } else {
        const { error } = await admin.from("game_party_members").delete().eq("party_id", member.party_id).eq("user_id", userId);
        if (error) throw error;
      }
      return reply({ ok: true });
    }

    if (action === "party_status") {
      const { data: member } = await admin.from("game_party_members").select("party_id").eq("user_id", userId).maybeSingle();
      const { data: invites } = await admin.from("game_party_invites").select("id,party_id,inviter_id,status,expires_at")
        .eq("invitee_id", userId).eq("status", "pending").gt("expires_at", new Date().toISOString());
      if (!member) return reply({ party: null, members: [], invites: invites ?? [] });
      const [partyResult, membersResult] = await Promise.all([
        admin.from("game_parties").select("*").eq("id", member.party_id).maybeSingle(),
        admin.from("game_party_members").select("user_id,member_role,joined_at").eq("party_id", member.party_id).order("joined_at"),
      ]);
      return reply({ party: partyResult.data, members: membersResult.data ?? [], invites: invites ?? [] });
    }

    if (action === "wallet") {
      const { error: createError } = await admin.from("game_wallets").upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });
      if (createError) throw createError;
      const { data, error } = await admin.from("game_wallets").select("coins,diamonds,xp,level,updated_at").eq("user_id", userId).single();
      if (error) throw error;
      const { data: ledger } = await admin.from("game_wallet_ledger").select("coins_delta,diamonds_delta,xp_delta,reason,created_at")
        .eq("user_id", userId).order("created_at", { ascending: false }).limit(20);
      return reply({ wallet: data, recent_transactions: ledger ?? [] });
    }

    if (action === "server_heartbeat") {
      const serverId = clean(body.server_id, 80);
      const host = clean(body.host, 255);
      const port = Number(body.port);
      const region = clean(body.region, 32);
      const queue = clean(body.queue_mode, 8);
      const mode = clean(body.game_mode, 8);
      const map = clean(body.map_id, 24);
      const current = Number(body.current_players ?? 0);
      const max = Number(body.max_players ?? 50);
      if (!serverId || !host || !Number.isInteger(port) || port < 1 || port > 65535 ||
          !allowedQueues.includes(queue) || !allowedModes.includes(mode) || !allowedMaps.includes(map) ||
          !Number.isInteger(current) || !Number.isInteger(max) || current < 0 || max < 2 || max > 50 || current > max) {
        return reply({ error: "invalid_server_heartbeat" }, 400);
      }
      const { error } = await admin.from("game_servers").upsert({
        server_id: serverId, host, port, region, queue_mode: queue, game_mode: mode, map_id: map,
        current_players: current, max_players: max, status: "online", last_heartbeat: new Date().toISOString(), updated_at: new Date().toISOString()
      }, { onConflict: "server_id" });
      if (error) throw error;
      return reply({ ok: true });
    }

    if (action === "server_claim") {
      const serverId = clean(body.server_id, 80);
      const { data, error } = await admin.rpc("game_claim_next_matchmaking_ticket", { p_server_id: serverId });
      if (error) throw error;
      return reply({ ticket: data?.[0] ?? null });
    }

    if (action === "economy_reward") {
      const user = clean(body.user_id, 50);
      const key = clean(body.idempotency_key, 120);
      const reason = clean(body.reason, 80);
      const coins = Number(body.coins_delta ?? 0);
      const diamonds = Number(body.diamonds_delta ?? 0);
      const xp = Number(body.xp_delta ?? 0);
      if (!user || key.length < 8 || reason.length < 2 ||
          ![coins,diamonds,xp].every(Number.isSafeInteger) ||
          Math.abs(coins)>1000000 || Math.abs(diamonds)>1000000 || Math.abs(xp)>10000000) {
        return reply({ error: "invalid_reward_payload" }, 400);
      }
      const { data, error } = await admin.rpc("game_apply_wallet_delta", {
        p_user_id: user, p_coins_delta: coins, p_diamonds_delta: diamonds, p_xp_delta: xp,
        p_reason: reason, p_idempotency_key: key
      });
      if (error) throw error;
      return reply({ wallet: data });
    }

    return reply({ error: "unknown_action" }, 400);
  } catch (e) {
    return reply({ error: e instanceof Error ? e.message : "internal_error" }, 500);
  }
});