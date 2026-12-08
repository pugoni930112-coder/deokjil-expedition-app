import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase'
import PhotocardChat from '../components/PhotocardChat'
import './Marketplace.css'

type ListingType = 'photocard_exchange' | 'goods_sale'
type ItemCondition = '미개봉' | '새상품' | '상태 좋음' | '사용감 있음'
type ExchangeDirection = 'member_to_do' | 'do_to_member' | 'do_to_do'
type MarketplaceMedia = { path: string; type: 'image' | 'video' }
type SelectedMarketplaceMedia = { file: File; previewUrl: string; type: 'image' | 'video' }

const MARKETPLACE_MEDIA_BUCKET = 'marketplace-goods-media'
const MAX_MARKETPLACE_MEDIA_COUNT = 5
const MAX_MARKETPLACE_MEDIA_SIZE = 25 * 1024 * 1024
const ALLOWED_MARKETPLACE_MEDIA_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif',
  'video/mp4', 'video/webm', 'video/quicktime',
])
const EXO_MEMBERS = ['D.O.', '수호', '찬열', '카이', '세훈', '그 외'] as const

type MarketplacePost = {
  id: string
  listing_type: ListingType
  artist_name: string
  item_name: string
  desired_item?: string | null
  item_condition?: ItemCondition
  price_krw?: number | null
  shipping_fee_krw?: number | null
  external_payment_url?: string | null
  media?: MarketplaceMedia[] | null
  description?: string
  status: 'open' | 'reserved' | 'completed'
  created_at: string
  is_owner?: boolean
}

type MarketplaceProps = {
  listingType: ListingType
  userId?: string
  onRequireSignIn: () => void
}

const emptyForm = {
  artistName: 'EXO',
  member: '수호',
  otherMember: '',
  exchangeDirection: 'member_to_do' as ExchangeDirection,
  itemName: '',
  desiredItem: '',
  condition: '상태 좋음' as ItemCondition,
  price: '',
  shippingMode: 'free' as 'free' | 'paid',
  shippingFee: '',
  externalPaymentUrl: '',
  description: '',
}

function normalizeExternalMarketplaceUrl(value: string) {
  try {
    const url = new URL(value.trim())
    const host = url.hostname.toLowerCase()
    if (url.protocol !== 'https:' || url.username || url.password || !host.includes('.') || url.pathname === '/') return null
    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host === 'localhost' || host.endsWith('.localhost')) return null
    return url.toString()
  } catch {
    return null
  }
}

function getExternalMarketplaceName(value?: string | null) {
  if (!value) return '외부 마켓'
  try {
    const host = new URL(value).hostname.toLowerCase()
    if (host === 'bunjang.co.kr' || host.endsWith('.bunjang.co.kr')) return '번개장터'
    if (host === 'daangn.com' || host.endsWith('.daangn.com')) return '당근'
    if (host === 'joongna.com' || host.endsWith('.joongna.com') || host === 'joongonara.co.kr' || host.endsWith('.joongonara.co.kr')) return '중고나라'
    return host
  } catch {
    return '외부 마켓'
  }
}

function getWantedPhotocardLabel(artistName: string) {
  if (artistName.includes('→ 도경수')) return '찾는 도경수 포카'
  if (artistName.includes('도경수 →')) return '찾는 멤버 포카'
  return '찾는 포카'
}

function Marketplace({ listingType, userId, onRequireSignIn }: MarketplaceProps) {
  const isExchange = listingType === 'photocard_exchange'
  const [posts, setPosts] = useState<MarketplacePost[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [form, setForm] = useState(emptyForm)
  const [selectedMedia, setSelectedMedia] = useState<SelectedMarketplaceMedia[]>([])
  const [retainedMedia, setRetainedMedia] = useState<MarketplaceMedia[]>([])
  const [originalMedia, setOriginalMedia] = useState<MarketplaceMedia[]>([])
  const [editingPostId, setEditingPostId] = useState<string | null>(null)
  const [selectedPost, setSelectedPost] = useState<MarketplacePost | null>(null)
  const [isLoadingPostDetails, setIsLoadingPostDetails] = useState(false)
  const [isDeletingPost, setIsDeletingPost] = useState(false)
  const [postDetailsError, setPostDetailsError] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'reserved'>('all')
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false)
  const [favoriteIds, setFavoriteIds] = useState<string[]>([])
  const [isChatOpen, setIsChatOpen] = useState(false)
  const [unreadChatCount, setUnreadChatCount] = useState(0)
  const [chatNotification, setChatNotification] = useState('')
  const [chatInitialPost, setChatInitialPost] = useState<{ id: string; title: string } | null>(null)
  const previewUrls = useRef(new Set<string>())
  const previousUnreadCount = useRef<number | null>(null)

  useEffect(() => {
    if (!isExchange) return
    try {
      const stored = window.localStorage.getItem(`photocard-favorites:${userId || 'guest'}`)
      setFavoriteIds(stored ? JSON.parse(stored) as string[] : [])
    } catch {
      setFavoriteIds([])
    }
  }, [isExchange, userId])

  const visiblePosts = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase('ko-KR')
    return posts.filter((post) => {
      const matchesQuery = !query || [post.artist_name, post.item_name, post.desired_item || '']
        .some((value) => value.toLocaleLowerCase('ko-KR').includes(query))
      const matchesStatus = statusFilter === 'all' || post.status === statusFilter
      const matchesFavorite = !showFavoritesOnly || favoriteIds.includes(post.id)
      return matchesQuery && matchesStatus && matchesFavorite
    })
  }, [favoriteIds, posts, searchQuery, showFavoritesOnly, statusFilter])

  const toggleFavorite = (postId: string) => {
    setFavoriteIds((current) => {
      const next = current.includes(postId) ? current.filter((id) => id !== postId) : [...current, postId]
      try {
        window.localStorage.setItem(`photocard-favorites:${userId || 'guest'}`, JSON.stringify(next))
      } catch { /* Favorites remain available for this page session if storage is disabled. */ }
      return next
    })
  }

  useEffect(() => () => {
    previewUrls.current.forEach((url) => URL.revokeObjectURL(url))
    previewUrls.current.clear()
  }, [])

  const clearSelectedMedia = () => {
    selectedMedia.forEach((item) => {
      URL.revokeObjectURL(item.previewUrl)
      previewUrls.current.delete(item.previewUrl)
    })
    setSelectedMedia([])
  }

  const handleMediaSelection = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    if (files.length === 0) return

    const invalidFile = files.find((file) =>
      !ALLOWED_MARKETPLACE_MEDIA_TYPES.has(file.type) || file.size > MAX_MARKETPLACE_MEDIA_SIZE,
    )
    if (invalidFile) {
      setError('JPG, PNG, WEBP, GIF, AVIF, MP4, WEBM, MOV 파일을 올려 주세요. 파일당 최대 25MB예요.')
      return
    }
    if (retainedMedia.length + selectedMedia.length + files.length > MAX_MARKETPLACE_MEDIA_COUNT) {
      setError(`사진과 영상은 합쳐서 최대 ${MAX_MARKETPLACE_MEDIA_COUNT}개까지 첨부할 수 있어요.`)
      return
    }

    const additions = files.map((file) => {
      const previewUrl = URL.createObjectURL(file)
      previewUrls.current.add(previewUrl)
      return { file, previewUrl, type: file.type.startsWith('video/') ? 'video' as const : 'image' as const }
    })
    setError('')
    setSelectedMedia((current) => [...current, ...additions])
  }

  const removeSelectedMedia = (index: number) => {
    setSelectedMedia((current) => {
      const removed = current[index]
      if (removed) {
        URL.revokeObjectURL(removed.previewUrl)
        previewUrls.current.delete(removed.previewUrl)
      }
      return current.filter((_, itemIndex) => itemIndex !== index)
    })
  }

  const loadPosts = useCallback(async () => {
    if (!isSupabaseConfigured()) {
      setPosts([])
      setIsLoading(false)
      return
    }

    setIsLoading(true)
    const client = getSupabaseClient()
    const response = userId
      ? await client
          .from('fan_marketplace_posts_member_details')
          .select('id, listing_type, artist_name, item_name, desired_item, item_condition, price_krw, shipping_fee_krw, media, description, status, created_at, is_owner, external_payment_url')
          .eq('listing_type', listingType)
          .in('status', ['open', 'reserved'])
          .order('created_at', { ascending: false })
      : await client
          .from('fan_marketplace_posts')
          .select('id, listing_type, artist_name, item_name, media, status, created_at')
          .eq('listing_type', listingType)
          .in('status', ['open', 'reserved'])
          .order('created_at', { ascending: false })
    const { data, error: loadError } = response

    if (loadError) {
      setError(`게시글을 불러오지 못했어요: ${loadError.message}`)
      setPosts([])
    } else {
      setError('')
      setPosts((data || []) as unknown as MarketplacePost[])
    }
    setIsLoading(false)
  }, [listingType, userId])

  useEffect(() => {
    void loadPosts()
  }, [loadPosts])

  const handleCreateClick = () => {
    if (!isSupabaseConfigured()) {
      setError('게시판 연결 설정을 완료하면 글을 등록할 수 있어요.')
      return
    }
    if (!userId) {
      onRequireSignIn()
      return
    }
    setError('')
    setEditingPostId(null)
    setRetainedMedia([])
    setOriginalMedia([])
    clearSelectedMedia()
    setForm(emptyForm)
    setIsFormOpen(true)
  }

  const handleEditPost = (post: MarketplacePost) => {
    if (!userId || !post.is_owner) return
    const label = post.artist_name.replace(/^EXO\s*[·・]\s*/, '')
    const direction: ExchangeDirection = isExchange
      ? label.includes('도경수 → 도경수') ? 'do_to_do'
        : label.startsWith('도경수 →') ? 'do_to_member' : 'member_to_do'
      : 'member_to_do'
    const otherMember = direction === 'do_to_member'
      ? label.split('→').slice(1).join('→').trim()
      : label.split('→')[0]?.trim() || ''
    const memberValue = isExchange ? (direction === 'do_to_do' ? '수호' : otherMember) : '수호'
    const member = EXO_MEMBERS.includes(memberValue as typeof EXO_MEMBERS[number]) ? memberValue : '그 외'

    setForm({
      ...emptyForm,
      artistName: post.artist_name,
      member,
      otherMember: member === '그 외' ? memberValue : '',
      exchangeDirection: direction,
      itemName: post.item_name,
      desiredItem: post.desired_item || '',
      condition: post.item_condition || '상태 좋음',
      price: post.price_krw == null ? '' : String(post.price_krw),
      shippingMode: post.shipping_fee_krw === 0 ? 'free' : 'paid',
      shippingFee: post.shipping_fee_krw == null || post.shipping_fee_krw === 0 ? '' : String(post.shipping_fee_krw),
      externalPaymentUrl: post.external_payment_url || '',
      description: post.description || '',
    })
    setEditingPostId(post.id)
    setRetainedMedia(post.media || [])
    setOriginalMedia(post.media || [])
    clearSelectedMedia()
    setError('')
    setSelectedPost(null)
    setIsFormOpen(true)
  }

  const handleDeletePost = async (post: MarketplacePost) => {
    if (!userId || !post.is_owner || !window.confirm('이 게시글을 삭제할까요? 삭제하면 되돌릴 수 없어요.')) return
    setIsDeletingPost(true)
    setPostDetailsError('')
    const client = getSupabaseClient()
    const { data, error: deleteError } = await client
      .from('fan_marketplace_posts')
      .delete()
      .eq('id', post.id)
      .select('id')
      .maybeSingle()
    if (deleteError || !data) {
      setPostDetailsError('게시글을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.')
      setIsDeletingPost(false)
      return
    }
    const paths = (post.media || []).map((item) => item.path)
    if (paths.length) await client.storage.from(MARKETPLACE_MEDIA_BUCKET).remove(paths)
    setPosts((current) => current.filter((item) => item.id !== post.id))
    setSelectedPost(null)
    setIsDeletingPost(false)
  }

  const removeRetainedMedia = (path: string) => {
    setRetainedMedia((current) => current.filter((item) => item.path !== path))
  }

  const handleOpenPost = async (post: MarketplacePost) => {
    if (!userId) {
      onRequireSignIn()
      return
    }
    setSelectedPost(post)
    setPostDetailsError('')
    setIsLoadingPostDetails(true)

    const { data, error: detailError } = await getSupabaseClient()
      .from('fan_marketplace_posts_member_details')
      .select('id, listing_type, artist_name, item_name, desired_item, item_condition, price_krw, shipping_fee_krw, media, description, status, created_at, is_owner, external_payment_url')
      .eq('id', post.id)
      .single()

    setIsLoadingPostDetails(false)
    if (detailError || !data) {
      setPostDetailsError('상품 정보를 다시 불러오지 못했어요. 잠시 후 다시 열어 주세요.')
      return
    }
    setSelectedPost((current) => current?.id === post.id ? data as MarketplacePost : current)
  }

  const handleStartChat = (post: MarketplacePost) => {
    if (!userId) {
      onRequireSignIn()
      return
    }
    setChatInitialPost({ id: post.id, title: post.item_name })
    setIsChatOpen(true)
  }

  const handleOpenInbox = () => {
    if (!userId) {
      onRequireSignIn()
      return
    }
    setChatInitialPost(null)
    setIsChatOpen(true)
  }

  const handleUnreadCountChange = useCallback((count: number) => {
    const previous = previousUnreadCount.current
    if (previous !== null && count > previous && !isChatOpen) {
      const newCount = count - previous
      setChatNotification(`새 채팅 메시지 ${newCount}개가 도착했어요.`)
    }
    previousUnreadCount.current = count
    setUnreadChatCount(count)
  }, [isChatOpen])

  useEffect(() => {
    if (!chatNotification) return
    const timer = window.setTimeout(() => setChatNotification(''), 7000)
    return () => window.clearTimeout(timer)
  }, [chatNotification])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')

    if (!userId) {
      onRequireSignIn()
      return
    }

    const itemName = form.itemName.trim()
    const desiredItem = form.desiredItem.trim()
    const memberName = form.exchangeDirection === 'do_to_do'
      ? 'D.O.'
      : form.member === '그 외' ? form.otherMember.trim() : form.member
    const price = Number(form.price)
    const shippingFee = form.shippingMode === 'free' ? 0 : Number(form.shippingFee)
    const externalPaymentUrl = isExchange || !form.externalPaymentUrl.trim() ? null : normalizeExternalMarketplaceUrl(form.externalPaymentUrl)
    if (!itemName || (isExchange && !desiredItem) || (!isExchange && (!Number.isFinite(price) || price <= 0))) {
      setError(isExchange ? '교환할 포카와 원하는 포카를 입력해 주세요.' : '굿즈 이름과 판매 가격을 입력해 주세요.')
      return
    }
    if (isExchange && form.exchangeDirection !== 'do_to_do' && (!memberName || memberName === 'D.O.')) {
      setError('도경수와 교환할 다른 멤버를 선택해 주세요.')
      return
    }
    if (!isExchange && form.shippingMode === 'paid' && (!Number.isInteger(shippingFee) || shippingFee <= 0)) {
      setError('택배비를 원 단위로 입력해 주세요.')
      return
    }
    if (!isExchange && form.externalPaymentUrl.trim() && !externalPaymentUrl) {
      setError('외부 마켓 상품 페이지의 HTTPS 링크를 확인해 주세요. 링크에 로그인 정보가 포함되면 안 돼요.')
      return
    }
    if (!isExchange && !editingPostId && !externalPaymentUrl) {
      setError('새 굿즈 판매 글에는 외부 마켓 상품 페이지 링크가 필요해요. 판매할 상품을 외부 마켓에도 등록한 뒤 링크를 붙여 주세요.')
      return
    }
    if (isExchange && form.member === '그 외' && !memberName) {
      setError('멤버 이름을 입력해 주세요.')
      return
    }

    setIsSaving(true)
    const client = getSupabaseClient()
    const uploadedPaths: string[] = []
    const uploadedMedia: MarketplaceMedia[] = []
    const extensionByType: Record<string, string> = {
      'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
      'image/gif': 'gif', 'image/avif': 'avif', 'video/mp4': 'mp4',
      'video/webm': 'webm', 'video/quicktime': 'mov',
    }

    try {
      for (const item of selectedMedia) {
        const path = `${userId}/${crypto.randomUUID()}.${extensionByType[item.file.type]}`
        const { error: uploadError } = await client.storage
          .from(MARKETPLACE_MEDIA_BUCKET)
          .upload(path, item.file, { contentType: item.file.type, upsert: false })
        if (uploadError) throw uploadError
        uploadedPaths.push(path)
        uploadedMedia.push({ path, type: item.type })
      }

      const postValues = {
        listing_type: listingType,
        artist_name: isExchange
          ? `EXO · ${form.exchangeDirection === 'member_to_do' ? `${memberName} → 도경수` : form.exchangeDirection === 'do_to_member' ? `도경수 → ${memberName}` : '도경수 → 도경수'}`
          : form.artistName.trim() || 'EXO',
        item_name: itemName,
        desired_item: isExchange ? desiredItem : null,
        item_condition: form.condition,
        price_krw: isExchange ? null : price,
        shipping_fee_krw: isExchange ? null : shippingFee,
        external_payment_url: isExchange ? null : externalPaymentUrl,
        media: [...retainedMedia, ...uploadedMedia],
        description: form.description.trim(),
      }
      if (editingPostId) {
        const { data: updatedPost, error: saveError } = await client
          .from('fan_marketplace_posts')
          .update(postValues)
          .eq('id', editingPostId)
          .select('id')
          .maybeSingle()
        if (saveError) throw saveError
        if (!updatedPost) throw new Error('수정 권한이 없거나 게시글을 찾을 수 없어요.')
        const retainedPaths = new Set(retainedMedia.map((item) => item.path))
        const removedPaths = originalMedia.filter((item) => !retainedPaths.has(item.path)).map((item) => item.path)
        if (removedPaths.length > 0) {
          await client.storage.from(MARKETPLACE_MEDIA_BUCKET).remove(removedPaths)
        }
      } else {
        const { error: saveError } = await client
          .from('fan_marketplace_posts')
          .insert({ user_id: userId, ...postValues })
        if (saveError) throw saveError
      }

      selectedMedia.forEach((item) => {
        URL.revokeObjectURL(item.previewUrl)
        previewUrls.current.delete(item.previewUrl)
      })
      setSelectedMedia([])
      setRetainedMedia([])
      setOriginalMedia([])
      setEditingPostId(null)
      setForm(emptyForm)
      setIsFormOpen(false)
      await loadPosts()
    } catch (saveError) {
      if (uploadedPaths.length > 0) {
        await client.storage.from(MARKETPLACE_MEDIA_BUCKET).remove(uploadedPaths)
      }
      setError(`글을 저장하지 못했어요: ${saveError instanceof Error ? saveError.message : '사진이나 영상 업로드를 확인해 주세요.'}`)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <section className={`marketplace-page${isExchange ? ' marketplace-exchange-page' : ''}`}>
      <div className="marketplace-heading">
        <span className="section-label">FAN MARKET</span>
        <h1>{isExchange ? '포카 교환' : '굿즈 판매'}</h1>
        <p>{isExchange ? '내가 가진 포카와 찾는 포카를 등록하고, 마음에 맞는 교환 상대를 찾아보세요.' : '소장한 굿즈를 소개하고 판매 글을 올려보세요.'}</p>
      </div>

      {isExchange && (
        <section className="photocard-discovery" aria-label="포토카드 찾기">
          <div className="photocard-discovery-copy">
            <span>FIND YOUR PHOTOCARD</span>
            <h2>찾던 포카, 여기서 찾아봐요</h2>
            <p>멤버 이름이나 포카 이름으로 검색해 보세요.</p>
          </div>
          <label className="photocard-search">
            <span aria-hidden="true">⌕</span>
            <input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="멤버명, 앨범명, 포카 이름 검색" aria-label="포토카드 검색" />
          </label>
        </section>
      )}

      <div className="marketplace-toolbar">
        {isExchange && <span className="photocard-result-count">포카 매물 <strong>{visiblePosts.length}</strong></span>}
        {isExchange && userId && <button className="photocard-inbox-button" type="button" onClick={handleOpenInbox} aria-label={`내 교환 채팅${unreadChatCount ? `, 읽지 않은 메시지 ${unreadChatCount}개` : ''}`}>
          내 교환 채팅{unreadChatCount > 0 && <span className="photocard-unread-badge">{unreadChatCount > 99 ? '99+' : unreadChatCount}</span>}
        </button>}
        <button className="marketplace-create-button" type="button" onClick={handleCreateClick}>
          {userId ? (isExchange ? '+ 내 포카 등록' : '+ 글쓰기') : '로그인 후 글쓰기'}
        </button>
      </div>

      {chatNotification && <div className="marketplace-chat-notification" role="status" aria-live="polite">
        <span>{chatNotification}</span>
        <button type="button" onClick={() => { setChatNotification(''); handleOpenInbox() }}>채팅 확인</button>
        <button type="button" className="marketplace-chat-notification-close" aria-label="알림 닫기" onClick={() => setChatNotification('')}>×</button>
      </div>}

      {isExchange && (
        <div className="photocard-filter-bar" aria-label="포카 매물 필터">
          <div className="photocard-status-filters">
            {([{ key: 'all', label: '전체 매물' }, { key: 'open', label: '교환 가능' }, { key: 'reserved', label: '대화 중' }] as const).map(({ key, label }) => (
              <button key={key} type="button" className={statusFilter === key ? 'is-active' : ''} aria-pressed={statusFilter === key} onClick={() => setStatusFilter(key)}>{label}</button>
            ))}
          </div>
          <button className={`photocard-favorites-toggle${showFavoritesOnly ? ' is-active' : ''}`} type="button" aria-pressed={showFavoritesOnly} onClick={() => setShowFavoritesOnly((value) => !value)}>♡ 찜한 포카</button>
        </div>
      )}

      {isExchange && (
        <aside className="photocard-trade-notice" aria-labelledby="photocard-trade-notice-title">
          <span aria-hidden="true">ⓘ</span>
          <div>
            <h2 id="photocard-trade-notice-title">포카 교환 안내</h2>
            <p>교환은 회원 간 직접 진행됩니다. 운영자는 거래 당사자가 아니며, 카드 상태·발송·분실·파손 등 개별 교환의 결과를 보증하지 않습니다. 교환 조건과 배송 방법을 거래 전에 충분히 확인해 주세요. 이 안내는 관련 법령에 따른 운영자의 책임을 제한하지 않습니다.</p>
          </div>
        </aside>
      )}

      {!isSupabaseConfigured() && (
        <p className="marketplace-connection-note">
          게시판 연결을 준비 중이에요. 연결 후 실제 게시글을 보고 등록할 수 있어요.
        </p>
      )}
      {error && <p className="marketplace-error" role="alert">{error}</p>}

      {posts.length > 0 && !userId && (
        <p className="marketplace-access-note">
          누구나 목록을 볼 수 있어요. 상세 내용과 거래 조건은 로그인한 회원만 확인할 수 있습니다.
        </p>
      )}

      {isLoading ? (
        <p className="marketplace-empty">게시글을 불러오는 중이에요…</p>
      ) : visiblePosts.length === 0 ? (
        <div className="marketplace-empty">
          <span aria-hidden="true">{isExchange ? '♡' : '✦'}</span>
          <h2>{posts.length > 0 ? '조건에 맞는 포카가 없어요' : '아직 등록된 글이 없어요'}</h2>
          <p>{isExchange ? (posts.length > 0 ? '검색어나 필터를 바꾸거나, 첫 교환 글을 올려보세요.' : '내 포카를 등록해 첫 교환을 시작해 보세요.') : '첫 굿즈 판매 글을 올려보세요.'}</p>
        </div>
      ) : (
        <div className={`marketplace-grid${isExchange ? ' photocard-grid' : ''}`}>
          {visiblePosts.map((post) => (
            <article className="marketplace-card" key={post.id}>
              <div className="marketplace-card-topline">
                <span className="marketplace-status">
                  {post.status === 'reserved' ? '예약중' : post.status === 'completed' ? '거래 완료' : isExchange ? '교환 가능' : '판매 중'}
                </span>
                <time dateTime={post.created_at}>{new Date(post.created_at).toLocaleDateString('ko-KR')}</time>
                {isExchange && <button className={`photocard-favorite${favoriteIds.includes(post.id) ? ' is-favorite' : ''}`} type="button" aria-label={favoriteIds.includes(post.id) ? '찜 해제' : '포카 찜하기'} aria-pressed={favoriteIds.includes(post.id)} onClick={() => toggleFavorite(post.id)}>{favoriteIds.includes(post.id) ? '♥' : '♡'}</button>}
              </div>
              <span className="marketplace-artist">{post.artist_name}</span>
              <h2><button className="marketplace-title-button" type="button" onClick={() => handleOpenPost(post)}>{post.item_name}</button></h2>
              {post.media && post.media.length > 0 && (
                <div className="marketplace-card-media" aria-label="상품 사진과 영상">
                  {post.media.map((item, index) => {
                    const { data } = getSupabaseClient().storage.from(MARKETPLACE_MEDIA_BUCKET).getPublicUrl(item.path)
                    return (
                      <button className="marketplace-card-media-item" key={item.path} type="button" onClick={() => handleOpenPost(post)} aria-label={`${post.item_name} 상세 보기`}>
                        {item.type === 'video' ? (
                          <video src={data.publicUrl} muted playsInline preload="metadata" aria-label={`${post.item_name} 영상 ${index + 1}`} />
                        ) : (
                          <img src={data.publicUrl} alt={`${post.item_name} 사진 ${index + 1}`} loading="lazy" />
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
              {isExchange && (!post.media || post.media.length === 0) && (
                <button className="photocard-image-placeholder" type="button" onClick={() => handleOpenPost(post)} aria-label={`${post.item_name} 상세 보기`}>
                  <span aria-hidden="true">✦</span>
                  <span>포카 사진을 확인해 보세요</span>
                </button>
              )}
              <button className="marketplace-details-button" type="button" onClick={() => handleOpenPost(post)}>상품 자세히 보기 <span aria-hidden="true">→</span></button>
              {userId ? (
                <>
                  <p className="marketplace-condition">상태 · {post.item_condition}</p>
                  {isExchange ? (
                    <p className="marketplace-desired"><span>{getWantedPhotocardLabel(post.artist_name)}</span>{post.desired_item}</p>
                  ) : (
                    <>
                      <p className="marketplace-price">{(post.price_krw || 0).toLocaleString('ko-KR')}원</p>
                      <p className="marketplace-shipping">
                        <span aria-hidden="true">↗</span>
                        {post.shipping_fee_krw === 0
                          ? '무료배송'
                          : post.shipping_fee_krw != null
                            ? `택배비 별도 · ${post.shipping_fee_krw.toLocaleString('ko-KR')}원`
                            : '택배비 정보 없음'}
                      </p>
                    </>
                  )}
                  {post.description && <p className="marketplace-description">{post.description}</p>}
                  <p className="marketplace-contact-note">
                    {isExchange ? '교환 문의 기능은 준비 중이에요.' : '거래는 외부 상품 페이지에서 진행돼요.'}
                  </p>
                </>
              ) : (
                <div className="marketplace-locked-details">
                  <span aria-hidden="true">🔒</span>
                  <p>상세 내용은 회원 전용입니다.</p>
                  <button type="button" onClick={onRequireSignIn}>로그인하고 글 보기</button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {!isExchange && (
        <aside className="marketplace-safety marketplace-transaction-notice" aria-labelledby="marketplace-transaction-title">
          <span className="marketplace-notice-label">거래 전 꼭 확인해 주세요</span>
          <h2 id="marketplace-transaction-title">외부 마켓에서 거래가 진행돼요</h2>
          <p>덕질 원정대에는 상품 정보를 올리고, 판매자가 등록한 번개장터·당근·중고나라 등 외부 상품 페이지로 이동할 수 있어요. 이 사이트는 결제금을 받거나 보관·정산하지 않습니다. 외부 마켓마다 안전결제 제공 여부와 이용 조건이 다르니, 공식 앱이나 웹사이트에서 판매자·상품·배송비와 결제 보호 내용을 확인하고 거래해 주세요. 메시지로 따로 받은 결제 링크나 계좌 송금은 피싱 위험에 주의하세요.</p>
          <div className="marketplace-payment-flow" aria-label="외부 마켓 거래 흐름">
            <span>외부 상품 확인</span><span aria-hidden="true">→</span>
            <span>마켓 결제 방식 확인</span><span aria-hidden="true">→</span>
            <span>배송·수령 확인</span><span aria-hidden="true">→</span>
            <span>해당 마켓에서 정산</span>
          </div>
          <p className="marketplace-payment-status">덕질 원정대가 연결하는 것은 외부 상품 페이지입니다. 결제·예치·환불·정산은 각 마켓의 정책에 따라 진행되며, 이 사이트가 외부 거래의 결제 보호를 제공하는 것은 아닙니다.</p>
        </aside>
      )}

      {selectedPost && (
        <div className="record-modal-overlay marketplace-detail-overlay" onClick={() => { setSelectedPost(null); setIsLoadingPostDetails(false) }}>
          <section className="record-modal marketplace-modal marketplace-detail-modal" role="dialog" aria-modal="true" aria-labelledby="marketplace-detail-title" onClick={(event) => event.stopPropagation()}>
            <div className="record-modal-header">
              <div>
                <span className="section-label">{isExchange ? 'FAN EXCHANGE' : 'FAN MARKET'}</span>
                <h2 id="marketplace-detail-title">{selectedPost.item_name}</h2>
              </div>
              <button className="record-modal-close" type="button" onClick={() => { setSelectedPost(null); setIsLoadingPostDetails(false) }} aria-label="상세 창 닫기">×</button>
            </div>
            <span className="marketplace-artist">{selectedPost.artist_name}</span>
            {selectedPost.is_owner && <div className="marketplace-owner-actions"><button type="button" disabled={isDeletingPost} onClick={() => handleEditPost(selectedPost)}>내 글 수정</button><button className="marketplace-owner-delete" type="button" disabled={isDeletingPost} onClick={() => void handleDeletePost(selectedPost)}>{isDeletingPost ? '삭제 중…' : '내 글 삭제'}</button></div>}
            {isLoadingPostDetails && <p className="marketplace-detail-loading">상품 정보를 불러오는 중이에요…</p>}
            {postDetailsError && <p className="marketplace-detail-error" role="alert">{postDetailsError}</p>}
            {selectedPost.media && selectedPost.media.length > 0 && (
              <div className="marketplace-detail-media">
                {selectedPost.media.map((item, index) => {
                  const { data } = getSupabaseClient().storage.from(MARKETPLACE_MEDIA_BUCKET).getPublicUrl(item.path)
                  return item.type === 'video' ? (
                    <video key={item.path} src={data.publicUrl} controls playsInline preload="metadata" aria-label={`${selectedPost.item_name} 영상 ${index + 1}`} />
                  ) : (
                    <img key={item.path} src={data.publicUrl} alt={`${selectedPost.item_name} 사진 ${index + 1}`} />
                  )
                })}
              </div>
            )}
            <p className="marketplace-condition">상태 · {selectedPost.item_condition || '상태 정보 없음'}</p>
            {isExchange ? (
              <p className="marketplace-desired"><span>{getWantedPhotocardLabel(selectedPost.artist_name)}</span>{selectedPost.desired_item || '정보 없음'}</p>
            ) : (
              <>
                <p className="marketplace-price">{selectedPost.price_krw != null ? `${selectedPost.price_krw.toLocaleString('ko-KR')}원` : '판매 가격 정보 없음'}</p>
                <p className="marketplace-shipping">{selectedPost.shipping_fee_krw === 0 ? '무료배송' : selectedPost.shipping_fee_krw != null ? `택배비 별도 · ${selectedPost.shipping_fee_krw.toLocaleString('ko-KR')}원` : '택배비 정보 없음'}</p>
              </>
            )}
            {selectedPost.description?.trim()
              ? <p className="marketplace-description marketplace-detail-description">{selectedPost.description}</p>
              : <p className="marketplace-description marketplace-detail-description">등록된 상품 설명이 없어요.</p>}
            {!isExchange && (
              <div className="marketplace-purchase-area">
                {selectedPost.external_payment_url ? <a
                  className="marketplace-purchase-button"
                  href={selectedPost.external_payment_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={selectedPost.status !== 'open'}
                  onClick={(event) => { if (selectedPost.status !== 'open') event.preventDefault() }}
                >
                  {selectedPost.status === 'reserved' ? '예약 중인 상품이에요' : `${getExternalMarketplaceName(selectedPost.external_payment_url)}에서 상품 확인`}
                  {selectedPost.status === 'open' && <span>{(selectedPost.price_krw || 0).toLocaleString('ko-KR')}원</span>}
                </a> : <button className="marketplace-purchase-button" type="button" disabled>외부 상품 링크가 없어요</button>}
                <p className="marketplace-purchase-caption">외부 마켓에서 가격과 배송비, 안전결제 제공 여부를 확인한 뒤 진행하세요.</p>
              </div>
            )}
            {isExchange ? (
              <div className="marketplace-purchase-area">
                <button className="marketplace-purchase-button photocard-chat-start-button" type="button" onClick={() => handleStartChat(selectedPost)}>
                  교환 채팅 시작하기 <span aria-hidden="true">♡</span>
                </button>
                <p className="marketplace-purchase-caption">개인정보를 공개하지 않고 글 작성자와 비공개로 대화해요.</p>
              </div>
            ) : <p className="marketplace-contact-note">이 사이트에서는 결제하지 않아요. 판매자가 외부 상품 링크를 등록하면 해당 서비스에서 거래할 수 있어요.</p>}
          </section>
        </div>
      )}

      {isFormOpen && (
        <div className="record-modal-overlay" onClick={() => !isSaving && setIsFormOpen(false)}>
          <section
            className="record-modal marketplace-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="marketplace-modal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="record-modal-header">
              <div>
                <span className="section-label">FAN MARKET</span>
                <h2 id="marketplace-modal-title">{editingPostId ? '게시글 수정' : isExchange ? '포카 교환 글쓰기' : '굿즈 판매 글쓰기'}</h2>
              </div>
              <button className="record-modal-close" type="button" onClick={() => setIsFormOpen(false)} aria-label="글쓰기 창 닫기">×</button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="marketplace-form-section">
                <h3>상품 정보</h3>
                {isExchange ? (
                  <>
                    <div className="record-modal-label">
                      아티스트 / 그룹
                      <div className="photocard-fixed-group">EXO <span>그룹 고정</span></div>
                    </div>
                    {form.exchangeDirection !== 'do_to_do' && <label className="record-modal-label">
                      교환할 멤버
                      <select value={form.member} onChange={(event) => setForm({ ...form, member: event.target.value, otherMember: '' })}>
                        {EXO_MEMBERS.map((member) => <option key={member}>{member}</option>)}
                      </select>
                    </label>}
                    {form.exchangeDirection !== 'do_to_do' && form.member === '그 외' && (
                      <label className="record-modal-label">
                        멤버 이름
                        <input required maxLength={30} value={form.otherMember} onChange={(event) => setForm({ ...form, otherMember: event.target.value })} placeholder="EXO 멤버 이름을 입력해 주세요" />
                      </label>
                    )}
                    <fieldset className="photocard-direction-fieldset">
                      <legend>교환 방향</legend>
                      <label className={form.exchangeDirection === 'member_to_do' ? 'is-selected' : ''}>
                        <input type="radio" name="exchangeDirection" value="member_to_do" checked={form.exchangeDirection === 'member_to_do'} onChange={() => setForm({ ...form, exchangeDirection: 'member_to_do' })} />
                        <span><strong>멤버 → 도경수</strong><small>선택한 멤버 포카를 보내고 도경수 포카를 찾아요</small></span>
                      </label>
                      <label className={form.exchangeDirection === 'do_to_member' ? 'is-selected' : ''}>
                        <input type="radio" name="exchangeDirection" value="do_to_member" checked={form.exchangeDirection === 'do_to_member'} onChange={() => setForm({ ...form, exchangeDirection: 'do_to_member' })} />
                        <span><strong>도경수 → 멤버</strong><small>도경수 포카를 보내고 선택한 멤버 포카를 찾아요</small></span>
                      </label>
                      <label className={form.exchangeDirection === 'do_to_do' ? 'is-selected' : ''}>
                        <input type="radio" name="exchangeDirection" value="do_to_do" checked={form.exchangeDirection === 'do_to_do'} onChange={() => setForm({ ...form, exchangeDirection: 'do_to_do' })} />
                        <span><strong>도경수 → 도경수</strong><small>다른 버전이나 특전의 도경수 포카를 교환해요</small></span>
                      </label>
                    </fieldset>
                  </>
                ) : (
                  <label className="record-modal-label">
                    아티스트 / 그룹
                    <input maxLength={60} value={form.artistName} onChange={(event) => setForm({ ...form, artistName: event.target.value })} />
                  </label>
                )}
                <label className="record-modal-label">
                  {isExchange ? (form.exchangeDirection === 'member_to_do' ? '보낼 멤버 포카 정보' : '보낼 도경수 포카 정보') : '굿즈 이름'}
                  <input required maxLength={100} value={form.itemName} onChange={(event) => setForm({ ...form, itemName: event.target.value })} placeholder={isExchange ? '예: 앨범명, 버전, 특전 등' : '예: 공식 응원봉'} />
                </label>
                <label className="record-modal-label">
                  상품 상태
                  <select value={form.condition} onChange={(event) => setForm({ ...form, condition: event.target.value as ItemCondition })}>
                    <option>미개봉</option>
                    <option>새상품</option>
                    <option>상태 좋음</option>
                    <option>사용감 있음</option>
                  </select>
                </label>
                <div className="marketplace-media-upload">
                  <label className="record-modal-label">
                    {isExchange ? '포카 사진 / 인증 영상' : '상품 사진 / 영상'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime"
                      multiple
                      disabled={isSaving || retainedMedia.length + selectedMedia.length >= MAX_MARKETPLACE_MEDIA_COUNT}
                      onChange={handleMediaSelection}
                    />
                  </label>
                  <p className="marketplace-form-hint">사진과 영상 합쳐 최대 5개, 파일당 25MB까지 첨부할 수 있어요. {isExchange ? '실물 상태를 잘 보여주는 사진을 올려주세요.' : '등록하면 상품 페이지에서 공개됩니다.'}</p>
                  {(retainedMedia.length > 0 || selectedMedia.length > 0) && (
                    <div className="marketplace-media-previews">
                      {retainedMedia.map((item) => {
                        const { data } = getSupabaseClient().storage.from(MARKETPLACE_MEDIA_BUCKET).getPublicUrl(item.path)
                        return (
                          <div className="marketplace-media-preview" key={`saved-${item.path}`}>
                            {item.type === 'video' ? <video src={data.publicUrl} controls preload="metadata" aria-label="기존 첨부 영상" /> : <img src={data.publicUrl} alt="기존 첨부 사진" />}
                            <button type="button" disabled={isSaving} onClick={() => removeRetainedMedia(item.path)} aria-label="기존 첨부 삭제">×</button>
                            <span>기존 {item.type === 'video' ? '영상' : '사진'}</span>
                          </div>
                        )
                      })}
                      {selectedMedia.map((item, index) => (
                        <div className="marketplace-media-preview" key={item.previewUrl}>
                          {item.type === 'video' ? (
                            <video src={item.previewUrl} controls preload="metadata" aria-label={`선택한 상품 영상 ${index + 1}`} />
                          ) : (
                            <img src={item.previewUrl} alt={`선택한 상품 사진 ${index + 1}`} />
                          )}
                          <button type="button" disabled={isSaving} onClick={() => removeSelectedMedia(index)} aria-label={`첨부 ${index + 1} 삭제`}>×</button>
                          <span>{item.type === 'video' ? '영상' : '사진'}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="marketplace-form-section">
                <h3>{isExchange ? '교환 조건' : '판매 및 배송'}</h3>
                {isExchange ? (
                  <label className="record-modal-label">
                    {form.exchangeDirection === 'member_to_do' ? '찾는 도경수 포카 정보' : form.exchangeDirection === 'do_to_member' ? '찾는 멤버 포카 정보' : '찾는 다른 도경수 포카 정보'}
                    <input required maxLength={120} value={form.desiredItem} onChange={(event) => setForm({ ...form, desiredItem: event.target.value })} placeholder="예: 앨범명, 버전, 특전 등" />
                  </label>
                ) : (
                  <>
                    <label className="record-modal-label">
                      판매 가격 (원)
                      <input required type="number" min="1" step="1" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} placeholder="예: 30000" />
                    </label>
                    <fieldset className="marketplace-shipping-fieldset">
                      <legend>택배비 설정</legend>
                      <div className="marketplace-shipping-options">
                        <label className={form.shippingMode === 'free' ? 'is-selected' : ''}>
                          <input type="radio" name="shippingMode" value="free" checked={form.shippingMode === 'free'} onChange={() => setForm({ ...form, shippingMode: 'free' })} />
                          무료배송
                        </label>
                        <label className={form.shippingMode === 'paid' ? 'is-selected' : ''}>
                          <input type="radio" name="shippingMode" value="paid" checked={form.shippingMode === 'paid'} onChange={() => setForm({ ...form, shippingMode: 'paid' })} />
                          배송비 별도
                        </label>
                      </div>
                      {form.shippingMode === 'paid' && (
                        <label className="record-modal-label marketplace-shipping-input">
                          택배비 (원)
                          <input required type="number" min="1" step="1" value={form.shippingFee} onChange={(event) => setForm({ ...form, shippingFee: event.target.value })} placeholder="예: 3000" />
                        </label>
                      )}
                      <p className="marketplace-form-hint">택배비는 상품 가격과 별도로 표시돼요. 외부 상품 페이지의 가격과 배송비도 결제 전에 확인해 주세요.</p>
                    </fieldset>
                  </>
                )}
                {!isExchange && <label className="record-modal-label">
                  외부 마켓 상품 페이지 링크 {editingPostId ? '(수정 선택사항)' : '(새 글 필수)'}
                  <input type="url" maxLength={500} value={form.externalPaymentUrl} onChange={(event) => setForm({ ...form, externalPaymentUrl: event.target.value })} placeholder="https://마켓주소/상품페이지" />
                  <span className="marketplace-form-hint">번개장터·당근·중고나라 등 외부 마켓에 같은 상품을 올린 뒤 상품 페이지 주소를 붙여 넣어 주세요. 구매자는 해당 마켓에서 결제 방식과 보호 조건을 직접 확인합니다. 이 사이트는 결제금을 받거나 보관하지 않아요.</span>
                </label>}
              </div>
              <div className="marketplace-form-section">
                <h3>상세 설명</h3>
                <label className="record-modal-label">
                  상품 설명
                  <textarea maxLength={1200} rows={4} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="상품 상태, 구성품, 거래 조건 등을 적어주세요." />
                </label>
              </div>
              <p className="marketplace-form-hint">전화번호, 주소, 계좌번호 등 개인정보는 적지 마세요.</p>
              {error && <p className="marketplace-error" role="alert">{error}</p>}
              <div className="record-modal-actions">
                <button className="record-cancel-button" type="button" disabled={isSaving} onClick={() => setIsFormOpen(false)}>취소</button>
                <button className="record-save-button" type="submit" disabled={isSaving}>{isSaving ? (editingPostId ? '수정 중…' : '등록 중…') : editingPostId ? '수정 완료' : '게시글 등록'}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {isExchange && <PhotocardChat
        isOpen={isChatOpen}
        userId={userId}
        initialPost={chatInitialPost}
        onClose={() => { setIsChatOpen(false); setChatInitialPost(null) }}
        onUnreadCountChange={handleUnreadCountChange}
      />}
    </section>
  )
}

export default Marketplace
