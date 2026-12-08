import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { getSupabaseClient } from '../lib/supabase'

type ChatTarget = { id: string; title: string }
type ChatThread = {
  id: string
  post_id: string
  buyer_id: string
  seller_id: string
  created_at: string
  postTitle: string
  counterpartyNickname?: string
  lastMessage?: ChatMessage
  unreadCount: number
}
type ChatMessage = {
  id: string
  conversation_id: string
  sender_id: string
  sender_nickname: string
  content: string
  created_at: string
}

type PhotocardChatProps = {
  isOpen: boolean
  userId?: string
  initialPost: ChatTarget | null
  onClose: () => void
  onUnreadCountChange: (count: number) => void
}

function PhotocardChat({ isOpen, userId, initialPost, onClose, onUnreadCountChange }: PhotocardChatProps) {
  const [threads, setThreads] = useState<ChatThread[]>([])
  const [activeThreadId, setActiveThreadId] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const messageRequest = useRef(0)
  const lastMarkedIncomingMessage = useRef(new Map<string, string>())
  const messageList = useRef<HTMLDivElement>(null)
  const shouldStickToBottom = useRef(true)

  const loadThreads = useCallback(async () => {
    if (!userId) return
    setIsLoading(true)
    const { data, error: queryError } = await getSupabaseClient()
      .from('fan_marketplace_chats')
      .select('id, post_id, buyer_id, seller_id, created_at')
      .order('created_at', { ascending: false })
    if (queryError) {
      setError(`채팅 목록을 불러오지 못했어요: ${queryError.message}`)
      setIsLoading(false)
      return
    }

    const rawThreads = data || []
    const postIds = [...new Set(rawThreads.map((thread) => thread.post_id))]
    const titles = new Map<string, string>()
    if (postIds.length) {
      const { data: postData } = await getSupabaseClient()
        .from('fan_marketplace_posts_member_details')
        .select('id, item_name')
        .in('id', postIds)
      ;(postData || []).forEach((post) => titles.set(post.id, post.item_name))
    }
    const threadIds = rawThreads.map((thread) => thread.id)
    const lastByThread = new Map<string, ChatMessage>()
    const counterpartByThread = new Map<string, string>()
    const readAtByThread = new Map<string, string>()
    if (threadIds.length) {
      const { data: readData, error: readQueryError } = await getSupabaseClient()
        .from('fan_marketplace_chat_reads')
        .select('conversation_id, last_read_at')
        .eq('user_id', userId)
        .in('conversation_id', threadIds)
      if (readQueryError) {
        setError(`읽지 않은 메시지를 확인하지 못했어요: ${readQueryError.message}`)
        setIsLoading(false)
        return
      }
      ;(readData || []).forEach((readState) => readAtByThread.set(readState.conversation_id, readState.last_read_at))
    }
    const unreadByThread = new Map<string, number>()
    if (threadIds.length) {
      const { data: messageData } = await getSupabaseClient()
        .from('fan_marketplace_chat_messages')
        .select('id, conversation_id, sender_id, sender_nickname, content, created_at')
        .in('conversation_id', threadIds)
        .order('created_at', { ascending: true })
      ;(messageData || []).forEach((message) => {
        const chatMessage = message as ChatMessage
        lastByThread.set(chatMessage.conversation_id, chatMessage)
        if (chatMessage.sender_id !== userId) {
          counterpartByThread.set(chatMessage.conversation_id, chatMessage.sender_nickname)
          const lastReadAt = readAtByThread.get(chatMessage.conversation_id)
          if (!lastReadAt || new Date(chatMessage.created_at).getTime() > new Date(lastReadAt).getTime()) {
            unreadByThread.set(chatMessage.conversation_id, (unreadByThread.get(chatMessage.conversation_id) || 0) + 1)
          }
        }
      })
    }
    const nextThreads = rawThreads.map((thread) => ({
      ...thread,
      postTitle: titles.get(thread.post_id) || '포카 교환 글',
      counterpartyNickname: counterpartByThread.get(thread.id),
      lastMessage: lastByThread.get(thread.id),
      unreadCount: unreadByThread.get(thread.id) || 0,
    })) as ChatThread[]
    setThreads(nextThreads)
    setUnreadCount(nextThreads.reduce((total, thread) => total + thread.unreadCount, 0))
    setError('')
    setIsLoading(false)
  }, [userId])

  const markThreadRead = useCallback(async (conversationId: string, newestIncomingAt: string) => {
    if (!userId) return false
    const client = getSupabaseClient()
    const { data: currentRead, error: currentReadError } = await client.from('fan_marketplace_chat_reads')
      .select('last_read_at').eq('conversation_id', conversationId).eq('user_id', userId).maybeSingle()
    if (currentReadError) {
      setError('읽음 상태를 확인하지 못했어요. 대화는 계속 확인할 수 있어요.')
      return false
    }
    const currentReadAt = currentRead?.last_read_at
    const lastReadAt = currentReadAt && new Date(currentReadAt).getTime() > new Date(newestIncomingAt).getTime()
      ? currentReadAt
      : newestIncomingAt
    const readWrite = currentRead
      ? await client.from('fan_marketplace_chat_reads').update({ last_read_at: lastReadAt })
        .eq('conversation_id', conversationId).eq('user_id', userId)
      : await client.from('fan_marketplace_chat_reads').insert({
        conversation_id: conversationId,
        user_id: userId,
        last_read_at: lastReadAt,
      })
    const readError = readWrite.error
    if (readError) {
      setError('읽음 상태를 저장하지 못했어요. 대화는 계속 확인할 수 있어요.')
      return false
    }
    window.dispatchEvent(new Event('marketplace-chat-read'))
    void loadThreads()
    return true
  }, [loadThreads, userId])

  const loadMessages = useCallback(async (conversationId: string) => {
    const requestId = ++messageRequest.current
    const { data, error: queryError } = await getSupabaseClient()
      .from('fan_marketplace_chat_messages')
      .select('id, conversation_id, sender_id, sender_nickname, content, created_at')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(300)
    if (queryError) {
      if (requestId === messageRequest.current) setError(`대화 내용을 불러오지 못했어요: ${queryError.message}`)
      return
    }
    const loadedMessages = ((data || []) as ChatMessage[]).reverse()
    if (requestId === messageRequest.current) setMessages(loadedMessages)
    if (isOpen && activeThreadId === conversationId && userId) {
      const newestIncoming = [...loadedMessages].reverse().find((message) => message.sender_id !== userId)
      if (newestIncoming && lastMarkedIncomingMessage.current.get(conversationId) !== newestIncoming.id) {
        if (await markThreadRead(conversationId, newestIncoming.created_at)) {
          lastMarkedIncomingMessage.current.set(conversationId, newestIncoming.id)
        }
      }
    }
  }, [activeThreadId, isOpen, markThreadRead, userId])

  useEffect(() => {
    const container = messageList.current
    if (container && shouldStickToBottom.current) container.scrollTop = container.scrollHeight
  }, [activeThreadId, messages])

  const startConversation = useCallback(async (post: ChatTarget) => {
    if (!userId) return
    setIsLoading(true)
    setError('')
    const client = getSupabaseClient()
    const { data, error: createError } = await client
      .from('fan_marketplace_chats')
      .insert({ post_id: post.id, buyer_id: userId })
      .select('id')
      .single()

    let conversationId = data?.id
    if (createError?.code === '23505') {
      const { data: existing } = await client
        .from('fan_marketplace_chats')
        .select('id')
        .eq('post_id', post.id)
        .eq('buyer_id', userId)
        .single()
      conversationId = existing?.id
    } else if (createError) {
      setError(createError.message.includes('own listing')
        ? '내가 올린 글에는 채팅을 시작할 수 없어요.'
        : '채팅을 시작하지 못했어요. 글이 아직 교환 가능한지 확인해 주세요.')
    }

    setIsLoading(false)
    if (conversationId) {
      setActiveThreadId(conversationId)
      setMessages([])
      await loadThreads()
    }
  }, [loadThreads, userId])

  useEffect(() => {
    if (!isOpen || !userId) return
    if (initialPost) void startConversation(initialPost)
    else {
      setActiveThreadId('')
      setMessages([])
      void loadThreads()
    }
  }, [initialPost, isOpen, loadThreads, startConversation, userId])

  useEffect(() => {
    onUnreadCountChange(unreadCount)
  }, [onUnreadCountChange, unreadCount])

  useEffect(() => {
    if (!userId) {
      setThreads([])
      setUnreadCount(0)
      return
    }
    void loadThreads()
    const timer = window.setInterval(() => void loadThreads(), 10000)
    return () => window.clearInterval(timer)
  }, [loadThreads, userId])

  useEffect(() => {
    if (!isOpen || !activeThreadId) return
    void loadMessages(activeThreadId)
    const timer = window.setInterval(() => void loadMessages(activeThreadId), 4000)
    return () => window.clearInterval(timer)
  }, [activeThreadId, isOpen, loadMessages])

  const activeThread = useMemo(() => threads.find((thread) => thread.id === activeThreadId), [activeThreadId, threads])

  const handleSend = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const content = draft.trim()
    if (!activeThreadId || !content || !userId) return
    setIsSending(true)
    setError('')
    const { error: sendError } = await getSupabaseClient()
      .from('fan_marketplace_chat_messages')
      .insert({ conversation_id: activeThreadId, content })
    if (sendError) {
      setError('메시지를 보내지 못했어요. 잠시 후 다시 시도해 주세요.')
    } else {
      setDraft('')
      await loadMessages(activeThreadId)
      await loadThreads()
    }
    setIsSending(false)
  }

  const handleDraftKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey) return
    event.preventDefault()
    // Windows IME uses keyCode 229 for the Enter that confirms a Hangul candidate.
    if (event.nativeEvent.isComposing && event.nativeEvent.keyCode === 229) return
    if (!draft.trim() || isSending) return
    const form = event.currentTarget.form
    if (form) form.requestSubmit()
  }

  if (!isOpen) return null

  return (
    <div className="record-modal-overlay marketplace-chat-overlay" onClick={onClose}>
      <section className="record-modal marketplace-chat-modal" role="dialog" aria-modal="true" aria-labelledby="photocard-chat-title" onClick={(event) => event.stopPropagation()}>
        <header className="marketplace-chat-header">
          <div>
            <span className="section-label">PRIVATE EXCHANGE CHAT</span>
            <h2 id="photocard-chat-title">{activeThreadId ? '포카 교환 채팅' : '내 교환 채팅'}</h2>
          </div>
          <button type="button" className="record-modal-close" aria-label="채팅 닫기" onClick={onClose}>×</button>
        </header>

        <div className={`marketplace-chat-body${activeThreadId ? ' has-active-thread' : ''}`}>
          <aside className="marketplace-chat-sidebar" aria-label="교환 대화 목록">
            <div className="marketplace-chat-sidebar-heading"><strong>대화 목록</strong><span>{threads.length}</span></div>
            {isLoading && threads.length === 0 ? <p className="marketplace-chat-empty">대화를 불러오는 중이에요…</p> : threads.length === 0 ? (
              <p className="marketplace-chat-empty">아직 대화가 없어요. 포카 글에서 교환 채팅을 시작해 보세요.</p>
            ) : threads.map((thread) => (
              <button type="button" className={`marketplace-chat-thread-row${thread.id === activeThreadId ? ' is-active' : ''}`} key={thread.id} aria-current={thread.id === activeThreadId ? 'true' : undefined} onClick={() => {
                if (thread.id === activeThreadId) return
                shouldStickToBottom.current = true
                setMessages([])
                setDraft('')
                setError('')
                setActiveThreadId(thread.id)
              }}>
                <span className="marketplace-chat-avatar" aria-hidden="true">✦</span>
                <span className="marketplace-chat-thread-copy"><strong>{thread.counterpartyNickname || (thread.seller_id === userId ? '새 구매자 문의' : '판매자')}</strong><span>{thread.postTitle}</span><span>{thread.lastMessage?.content || '첫 메시지를 보내 보세요.'}</span></span>
                <span className="marketplace-chat-thread-indicators">{thread.unreadCount > 0 && <span className="marketplace-chat-unread-count">{thread.unreadCount > 99 ? '99+' : thread.unreadCount}</span>}<time>{thread.lastMessage ? new Date(thread.lastMessage.created_at).toLocaleDateString('ko-KR') : ''}</time></span>
              </button>
            ))}
          </aside>
          <div className="marketplace-chat-conversation">
            {activeThread ? <>
              <div className="marketplace-chat-thread-heading">
                <div><strong>{activeThread.counterpartyNickname || (activeThread.seller_id === userId ? '새 구매자 문의' : '판매자')}</strong><span>{activeThread.postTitle} · 비공개 대화</span></div>
              </div>
              <div className="marketplace-chat-messages" aria-live="polite" ref={messageList} onScroll={(event) => {
                const container = event.currentTarget
                shouldStickToBottom.current = container.scrollHeight - container.scrollTop - container.clientHeight < 120
              }}>
                {isLoading && messages.length === 0 && <p className="marketplace-chat-empty">대화를 불러오는 중이에요…</p>}
                {!isLoading && messages.length === 0 && <p className="marketplace-chat-empty">첫 메시지로 교환 문의를 시작해 보세요.</p>}
                {messages.map((message) => (
                  <div className={`marketplace-chat-message${message.sender_id === userId ? ' is-mine' : ''}`} key={message.id}>
                    {message.sender_id !== userId && <strong>{message.sender_nickname}</strong>}
                    <p>{message.content}</p>
                    <time dateTime={message.created_at}>{new Date(message.created_at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
                  </div>
                ))}
              </div>
              <form className="marketplace-chat-compose" onSubmit={handleSend}>
                <textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={handleDraftKeyDown} maxLength={2000} rows={2} placeholder="메시지 입력 · Enter 전송 / Shift+Enter 줄바꿈" aria-label="메시지 내용" />
                <button type="submit" disabled={!draft.trim() || isSending}>{isSending ? '전송 중…' : '보내기'}</button>
              </form>
            </> : <p className="marketplace-chat-empty marketplace-chat-select-prompt">대화 목록에서 상대를 선택하면 메시지가 보여요.</p>}
          </div>
        </div>
        {error && <p className="marketplace-chat-error" role="alert">{error}</p>}
        <p className="marketplace-chat-privacy">운영자에게 자동 전달되는 문의함이 아니라, 해당 글의 작성자와 문의 회원만 참여하는 1:1 대화예요. 전화번호나 주소는 공개 글에 올리지 말고, 거래 상대를 확인한 뒤 채팅에서 필요한 정보만 신중하게 공유해 주세요.</p>
      </section>
    </div>
  )
}

export default PhotocardChat
