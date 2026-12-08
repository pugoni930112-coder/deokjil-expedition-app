import { createClient, type User } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type Action = 'record-activity' | 'check-admin' | 'list-users' | 'set-admin' | 'delete-user' | 'self-delete'

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function asMessage(error: unknown) {
  return error instanceof Error ? error.message : '요청을 처리하지 못했어요.'
}

const projectUrl = Deno.env.get('SUPABASE_URL')!
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const adminClient = createClient(projectUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

async function collectUserFiles(bucket: string, prefix: string): Promise<string[]> {
  const files: string[] = []
  let offset = 0
  while (true) {
    const { data, error } = await adminClient.storage.from(bucket).list(prefix, {
      limit: 1000,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    })
    if (error) throw error
    const entries = data || []
    for (const entry of entries) {
      const path = `${prefix}/${entry.name}`
      if (entry.id === null) files.push(...await collectUserFiles(bucket, path))
      else files.push(path)
    }
    if (entries.length < 1000) break
    offset += entries.length
  }
  return files
}

async function removeUserFiles(userId: string) {
  const { data: buckets, error: bucketError } = await adminClient.storage.listBuckets()
  if (bucketError) throw bucketError
  for (const bucket of buckets || []) {
    const paths = await collectUserFiles(bucket.id, userId)
    for (let index = 0; index < paths.length; index += 1000) {
      const { error } = await adminClient.storage.from(bucket.id).remove(paths.slice(index, index + 1000))
      if (error) throw error
    }
  }
}

async function deleteAccount(user: User) {
  await removeUserFiles(user.id)
  const { error } = await adminClient.auth.admin.deleteUser(user.id)
  if (error) throw error
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return respond(405, { error: 'method_not_allowed' })

  try {
    const authorization = req.headers.get('Authorization') || ''
    const token = authorization.replace(/^Bearer\s+/i, '')
    if (!token) return respond(401, { error: '로그인이 필요해요.' })
    const { data: authData, error: authError } = await adminClient.auth.getUser(token)
    if (authError || !authData.user) return respond(401, { error: '로그인 정보를 확인하지 못했어요.' })
    const actor = authData.user
    const body = await req.json().catch(() => ({})) as Record<string, unknown>
    const action = body.action as Action | undefined
    if (!['record-activity', 'check-admin', 'list-users', 'set-admin', 'delete-user', 'self-delete'].includes(action || '')) {
      return respond(400, { error: '지원하지 않는 요청이에요.' })
    }

    if (action === 'record-activity') {
      const { error } = await adminClient.from('app_member_activity').upsert({
        user_id: actor.id,
        last_seen_at: new Date().toISOString(),
      }, { onConflict: 'user_id' })
      if (error) throw error
      return respond(200, { success: true })
    }

    if (action === 'self-delete') {
      const { data: actorAdmin, error: adminLookupError } = await adminClient
        .from('app_admins').select('user_id').eq('user_id', actor.id).maybeSingle()
      if (adminLookupError) throw adminLookupError
      if (actorAdmin) {
        const { data: admins, error: countError } = await adminClient.from('app_admins').select('user_id')
        if (countError) throw countError
        if ((admins || []).length <= 1) return respond(409, { error: '마지막 운영자 계정이에요. 먼저 다른 회원을 운영자로 지정한 뒤 탈퇴해 주세요.' })
      }
      await deleteAccount(actor)
      return respond(200, { success: true })
    }

    const { data: actorAdmin, error: adminLookupError } = await adminClient
      .from('app_admins').select('user_id').eq('user_id', actor.id).maybeSingle()
    if (adminLookupError) throw adminLookupError
    if (action === 'check-admin') return respond(200, { isAdmin: Boolean(actorAdmin) })
    if (!actorAdmin) return respond(403, { error: '운영자 권한이 필요해요.' })

    if (action === 'list-users') {
      const [{ data: userData, error: usersError }, { data: adminRows, error: adminsError }, { data: activityRows, error: activityError }] = await Promise.all([
        adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 }),
        adminClient.from('app_admins').select('user_id'),
        adminClient.from('app_member_activity').select('user_id, last_seen_at'),
      ])
      if (usersError) throw usersError
      if (adminsError) throw adminsError
      if (activityError) throw activityError
      const adminIds = new Set((adminRows || []).map((row) => row.user_id))
      const activityByUser = new Map((activityRows || []).map((row) => [row.user_id, row.last_seen_at]))
      const users = (userData.users || []).map((user) => ({
        id: user.id,
        email: user.email || '',
        nickname: typeof user.user_metadata?.nickname === 'string' ? user.user_metadata.nickname : '닉네임 없음',
        created_at: user.created_at,
        last_sign_in_at: user.last_sign_in_at || null,
        last_seen_at: activityByUser.get(user.id) || null,
        is_admin: adminIds.has(user.id),
      }))
      return respond(200, { isAdmin: true, users })
    }

    const targetId = typeof body.userId === 'string' ? body.userId : ''
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId)) return respond(400, { error: '회원 정보를 확인하지 못했어요.' })

    if (action === 'set-admin') {
      const isAdmin = body.isAdmin === true
      if (isAdmin) {
        const { error } = await adminClient.from('app_admins').insert({ user_id: targetId })
        if (error) throw error
      } else {
        const { data: admins, error: countError } = await adminClient.from('app_admins').select('user_id')
        if (countError) throw countError
        if ((admins || []).length <= 1) return respond(409, { error: '운영자가 최소 한 명은 남아 있어야 해요.' })
        const { error } = await adminClient.from('app_admins').delete().eq('user_id', targetId)
        if (error) throw error
      }
      return respond(200, { success: true })
    }

    if (targetId === actor.id) return respond(400, { error: '내 계정은 회원 관리에서 삭제할 수 없어요. 회원 탈퇴 메뉴를 이용해 주세요.' })
    const { data: targetAdmin, error: targetAdminError } = await adminClient
      .from('app_admins').select('user_id').eq('user_id', targetId).maybeSingle()
    if (targetAdminError) throw targetAdminError
    if (targetAdmin) return respond(409, { error: '운영자 계정은 회원 관리에서 바로 삭제할 수 없어요. 먼저 운영자 권한을 해제해 주세요.' })

    const { data: targetUserData, error: targetUserError } = await adminClient.auth.admin.getUserById(targetId)
    if (targetUserError || !targetUserData.user) return respond(404, { error: '회원을 찾을 수 없어요.' })
    await deleteAccount(targetUserData.user)
    return respond(200, { success: true })
  } catch (error) {
    console.error('account-management failed:', error)
    return respond(500, { error: asMessage(error) })
  }
})
