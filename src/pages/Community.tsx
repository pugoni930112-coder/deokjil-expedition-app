import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase'
import './Community.css'

const categories = ['정보', '공연·티켓', '굿즈', '맛집·장소', '자유'] as const
type CommunityCategory = typeof categories[number]
type AttachmentKind = 'image' | 'video' | 'file'
type CommunityAttachment = { path: string; name: string; mime: string; kind: AttachmentKind; url?: string; loadFailed?: boolean }
type SelectedAttachment = { file: File; previewUrl?: string; kind: AttachmentKind }
type CommunityPost = {
  id: string
  category: CommunityCategory
  title: string
  content: string
  author_nickname: string
  created_at: string
  attachments?: CommunityAttachment[] | null
  is_owner?: boolean
}
type CommunityComment = { id: string; post_id: string; author_nickname: string; content: string; created_at: string; is_owner: boolean }

type CommunityProps = {
  userId?: string
  onRequireSignIn: () => void
}

const ATTACHMENT_BUCKET = 'fan-community-attachments'
const MAX_ATTACHMENT_COUNT = 5
const MAX_ATTACHMENT_SIZE = 25 * 1024 * 1024
const ALLOWED_ATTACHMENT_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif',
  'video/mp4', 'video/webm', 'video/quicktime', 'application/pdf',
])

function Community({ userId, onRequireSignIn }: CommunityProps) {
  const [posts, setPosts] = useState<CommunityPost[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isComposerOpen, setIsComposerOpen] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [activeCategory, setActiveCategory] = useState<'전체' | CommunityCategory>('전체')
  const [search, setSearch] = useState('')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [category, setCategory] = useState<CommunityCategory>('정보')
  const [selectedPost, setSelectedPost] = useState<CommunityPost | null>(null)
  const [comments, setComments] = useState<CommunityComment[]>([])
  const [commentDraft, setCommentDraft] = useState('')
  const [isLoadingComments, setIsLoadingComments] = useState(false)
  const [isSavingComment, setIsSavingComment] = useState(false)
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null)
  const [editingCommentDraft, setEditingCommentDraft] = useState('')
  const [busyCommentId, setBusyCommentId] = useState<string | null>(null)
  const [detailAttachments, setDetailAttachments] = useState<CommunityAttachment[]>([])
  const [previewImage, setPreviewImage] = useState<{ url: string; name: string } | null>(null)
  const [selectedFiles, setSelectedFiles] = useState<SelectedAttachment[]>([])
  const [retainedAttachments, setRetainedAttachments] = useState<CommunityAttachment[]>([])
  const [originalAttachments, setOriginalAttachments] = useState<CommunityAttachment[]>([])
  const [editingPostId, setEditingPostId] = useState<string | null>(null)
  const [isDeletingPost, setIsDeletingPost] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const previewUrls = useRef(new Set<string>())
  const detailRequest = useRef(0)

  useEffect(() => () => {
    previewUrls.current.forEach((url) => URL.revokeObjectURL(url))
    previewUrls.current.clear()
  }, [])

  useEffect(() => {
    if (!previewImage) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreviewImage(null)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [previewImage])

  const loadPosts = useCallback(async () => {
    if (!isSupabaseConfigured()) {
      setPosts([])
      setIsLoading(false)
      return
    }

    setIsLoading(true)
    const { data, error: loadError } = await getSupabaseClient()
      .from('fan_community_posts_public')
      .select('id, category, title, content, author_nickname, created_at, attachments, is_owner')
      .order('created_at', { ascending: false })
      .limit(100)

    if (loadError) {
      setError(`게시글을 불러오지 못했어요: ${loadError.message}`)
      setPosts([])
    } else {
      setError('')
      setPosts((data || []) as CommunityPost[])
    }
    setIsLoading(false)
  }, [])

  useEffect(() => {
    void loadPosts()
  }, [loadPosts])

  const visiblePosts = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase('ko-KR')
    return posts.filter((post) => {
      const matchesCategory = activeCategory === '전체' || post.category === activeCategory
      const matchesSearch = !normalizedSearch
        || post.title.toLocaleLowerCase('ko-KR').includes(normalizedSearch)
        || post.content.toLocaleLowerCase('ko-KR').includes(normalizedSearch)
        || post.author_nickname.toLocaleLowerCase('ko-KR').includes(normalizedSearch)
      return matchesCategory && matchesSearch
    })
  }, [activeCategory, posts, search])

  const clearSelectedFiles = () => {
    selectedFiles.forEach((item) => {
      if (item.previewUrl) {
        URL.revokeObjectURL(item.previewUrl)
        previewUrls.current.delete(item.previewUrl)
      }
    })
    setSelectedFiles([])
  }

  const handleWriteClick = () => {
    if (!userId) {
      onRequireSignIn()
      return
    }
    setTitle('')
    setContent('')
    setCategory(activeCategory === '전체' ? '정보' : activeCategory)
    setEditingPostId(null)
    setRetainedAttachments([])
    setOriginalAttachments([])
    setError('')
    setNotice('')
    clearSelectedFiles()
    setSelectedPost(null)
    setIsComposerOpen(true)
  }

  const handleFileSelection = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    if (files.length === 0) return
    const invalidFile = files.find((file) => !ALLOWED_ATTACHMENT_TYPES.has(file.type) || file.size > MAX_ATTACHMENT_SIZE)
    if (invalidFile) {
      setError('JPG, PNG, WEBP, GIF, AVIF, MP4, WEBM, MOV, PDF 파일을 올려 주세요. 파일당 최대 25MB예요.')
      return
    }
    if (retainedAttachments.length + selectedFiles.length + files.length > MAX_ATTACHMENT_COUNT) {
      setError(`첨부파일은 최대 ${MAX_ATTACHMENT_COUNT}개까지 올릴 수 있어요.`)
      return
    }
    const added = files.map((file) => {
      const kind: AttachmentKind = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : 'file'
      const previewUrl = kind === 'file' ? undefined : URL.createObjectURL(file)
      if (previewUrl) previewUrls.current.add(previewUrl)
      return { file, previewUrl, kind }
    })
    setSelectedFiles((current) => [...current, ...added])
    setError('')
  }

  const removeSelectedFile = (index: number) => {
    setSelectedFiles((current) => {
      const removed = current[index]
      if (removed?.previewUrl) {
        URL.revokeObjectURL(removed.previewUrl)
        previewUrls.current.delete(removed.previewUrl)
      }
      return current.filter((_, fileIndex) => fileIndex !== index)
    })
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setNotice('')
    const normalizedTitle = title.trim()
    const normalizedContent = content.trim()

    if (normalizedTitle.length < 2 || normalizedTitle.length > 100) {
      setError('제목은 2~100자로 입력해 주세요.')
      return
    }
    if (!normalizedContent || normalizedContent.length > 5000) {
      setError('내용을 입력해 주세요. (최대 5,000자)')
      return
    }
    if (!userId) {
      onRequireSignIn()
      return
    }

    setIsSaving(true)
    const client = getSupabaseClient()
    const postId = editingPostId || crypto.randomUUID()
    const uploadedPaths: string[] = []
    let saveMessage = ''
    const attachments: CommunityAttachment[] = []

    for (const item of selectedFiles) {
      const safeName = item.file.name.replace(/[\\/]/g, '_').slice(-120)
      const extension = safeName.includes('.') ? safeName.split('.').pop() : 'bin'
      const path = `${userId}/${postId}/${crypto.randomUUID()}.${extension}`
      const { error: uploadError } = await client.storage.from(ATTACHMENT_BUCKET).upload(path, item.file, {
        contentType: item.file.type,
        upsert: false,
      })
      if (uploadError) {
        saveMessage = `첨부파일을 올리지 못했어요: ${uploadError.message}`
        break
      }
      uploadedPaths.push(path)
      attachments.push({ path, name: safeName, mime: item.file.type, kind: item.kind })
    }

    const savedAttachments = [
      ...retainedAttachments.map(({ path, name, mime, kind }) => ({ path, name, mime, kind })),
      ...attachments,
    ]
    if (!saveMessage && editingPostId) {
      const { data, error: saveError } = await client.from('fan_community_posts')
        .update({ category, title: normalizedTitle, content: normalizedContent, attachments: savedAttachments })
        .eq('id', editingPostId).select('id').maybeSingle()
      if (saveError || !data) saveMessage = `글을 수정하지 못했어요${saveError ? `: ${saveError.message}` : '.'}`
      else {
        const kept = new Set(retainedAttachments.map((item) => item.path))
        const removed = originalAttachments.filter((item) => !kept.has(item.path)).map((item) => item.path)
        if (removed.length) await client.storage.from(ATTACHMENT_BUCKET).remove(removed)
      }
    } else if (!saveMessage) {
      const { error: saveError } = await client.from('fan_community_posts').insert({
        id: postId, user_id: userId, category, title: normalizedTitle, content: normalizedContent, attachments: savedAttachments,
      })
      if (saveError) saveMessage = `글을 등록하지 못했어요: ${saveError.message}`
    }

    if (saveMessage && uploadedPaths.length > 0) {
      await client.storage.from(ATTACHMENT_BUCKET).remove(uploadedPaths)
    }
    if (saveMessage) {
      setError(saveMessage)
    } else {
      clearSelectedFiles()
      setRetainedAttachments([])
      setOriginalAttachments([])
      setEditingPostId(null)
      setIsComposerOpen(false)
      setNotice(editingPostId ? '게시글을 수정했어요.' : '글을 등록했어요.')
      await loadPosts()
    }
    setIsSaving(false)
  }

  const handleEditPost = (post: CommunityPost) => {
    if (!post.is_owner) return
    const attachments = detailAttachments.length ? detailAttachments : post.attachments || []
    setEditingPostId(post.id)
    setTitle(post.title)
    setContent(post.content)
    setCategory(post.category)
    setRetainedAttachments(attachments)
    setOriginalAttachments(post.attachments || [])
    clearSelectedFiles()
    setSelectedPost(null)
    setIsComposerOpen(true)
    setError('')
    setNotice('')
  }

  const handleDeletePost = async (post: CommunityPost) => {
    if (!userId || !post.is_owner || !window.confirm('이 게시글을 삭제할까요? 첨부파일도 함께 삭제돼요.')) return
    setIsDeletingPost(true)
    const client = getSupabaseClient()
    const { data, error: deleteError } = await client.from('fan_community_posts')
      .delete().eq('id', post.id).select('id').maybeSingle()
    if (deleteError || !data) {
      setError('게시글을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.')
      setIsDeletingPost(false)
      return
    }
    const paths = (post.attachments || []).map((item) => item.path)
    if (paths.length) await client.storage.from(ATTACHMENT_BUCKET).remove(paths)
    setPosts((current) => current.filter((item) => item.id !== post.id))
    setSelectedPost(null)
    setNotice('게시글을 삭제했어요.')
    setIsDeletingPost(false)
  }

  const openPost = async (post: CommunityPost) => {
    const requestId = ++detailRequest.current
    setSelectedPost(post)
    setComments([])
    setCommentDraft('')
    setEditingCommentId(null)
    setIsComposerOpen(false)
    setIsLoadingComments(true)
    const { data: commentData, error: commentsError } = await getSupabaseClient()
      .from('fan_community_post_comments_public')
      .select('id, post_id, author_nickname, content, created_at, is_owner')
      .eq('post_id', post.id).order('created_at', { ascending: true })
    if (requestId === detailRequest.current) {
      setComments(commentData || [])
      setIsLoadingComments(false)
      if (commentsError) setError(`댓글을 불러오지 못했어요: ${commentsError.message}`)
    }
    const attachments = post.attachments || []
    setDetailAttachments(attachments)
    if (!attachments.length) return
    const client = getSupabaseClient()
    const withUrls = await Promise.all(attachments.map(async (attachment) => {
      const { data, error: signError } = await client.storage.from(ATTACHMENT_BUCKET).createSignedUrl(attachment.path, 60 * 60)
      return { ...attachment, url: signError ? undefined : data?.signedUrl, loadFailed: Boolean(signError) }
    }))
    if (requestId === detailRequest.current) setDetailAttachments(withUrls)
  }

  const handleSubmitComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const normalized = commentDraft.trim()
    if (!selectedPost || !normalized || normalized.length > 1000) return
    if (!userId) { onRequireSignIn(); return }
    setIsSavingComment(true)
    setError('')
    const { error: saveError } = await getSupabaseClient().from('fan_community_post_comments')
      .insert({ post_id: selectedPost.id, content: normalized })
    if (saveError) setError(`댓글을 등록하지 못했어요: ${saveError.message}`)
    else {
      setCommentDraft('')
      const { data } = await getSupabaseClient().from('fan_community_post_comments_public')
        .select('id, post_id, author_nickname, content, created_at, is_owner')
        .eq('post_id', selectedPost.id).order('created_at', { ascending: true })
      setComments(data || [])
    }
    setIsSavingComment(false)
  }

  const handleSaveComment = async (commentId: string) => {
    const normalized = editingCommentDraft.trim()
    if (!userId || !normalized || normalized.length > 1000) return
    setBusyCommentId(commentId)
    const { data, error: saveError } = await getSupabaseClient().from('fan_community_post_comments')
      .update({ content: normalized }).eq('id', commentId).select('id').maybeSingle()
    if (saveError || !data) setError('댓글을 수정하지 못했어요. 잠시 후 다시 시도해 주세요.')
    else {
      setComments((current) => current.map((comment) => comment.id === commentId ? { ...comment, content: normalized } : comment))
      setEditingCommentId(null)
      setEditingCommentDraft('')
    }
    setBusyCommentId(null)
  }

  const handleDeleteComment = async (commentId: string) => {
    if (!userId || !window.confirm('이 댓글을 삭제할까요?')) return
    setBusyCommentId(commentId)
    const { data, error: deleteError } = await getSupabaseClient().from('fan_community_post_comments')
      .delete().eq('id', commentId).select('id').maybeSingle()
    if (deleteError || !data) setError('댓글을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.')
    else setComments((current) => current.filter((comment) => comment.id !== commentId))
    setBusyCommentId(null)
  }

  return (
    <section className="community-page">
      <header className="community-heading">
        <span className="section-label">FAN COMMUNITY</span>
        <h1>정보 공유</h1>
        <p>공연 소식부터 팬들만 아는 꿀팁까지, 함께 나눠요.</p>
      </header>

      <div className="community-toolbar">
        <div className="community-search-wrap">
          <input type="search" aria-label="게시글 검색" placeholder="제목, 내용, 닉네임 검색" value={search} onChange={(event) => setSearch(event.target.value)} />
          <span aria-hidden="true">⌕</span>
        </div>
        <button className="community-write-button" type="button" onClick={handleWriteClick}>
          <span aria-hidden="true">＋</span> 글쓰기
        </button>
      </div>

      {isComposerOpen && (
        <section className="community-composer-inline" aria-labelledby="community-composer-title">
          <div className="community-inline-heading">
            <div><span className="section-label">FAN COMMUNITY</span><h2 id="community-composer-title">{editingPostId ? '게시글 수정' : '새 게시글'}</h2></div>
            <button className="community-text-button" type="button" disabled={isSaving} onClick={() => setIsComposerOpen(false)}>작성 취소</button>
          </div>
          <form onSubmit={handleSubmit}>
            <label className="community-field">카테고리
              <select value={category} onChange={(event) => setCategory(event.target.value as CommunityCategory)}>
                {categories.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <label className="community-field">제목
              <input required minLength={2} maxLength={100} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="제목을 입력해 주세요" />
            </label>
            <label className="community-field">내용
              <textarea required maxLength={5000} rows={8} value={content} onChange={(event) => setContent(event.target.value)} placeholder="팬들과 나누고 싶은 정보를 적어 주세요." />
            </label>
            <div className="community-attachment-control">
              <div><strong>첨부파일</strong><span>사진·동영상·PDF, 최대 5개 · 파일당 25MB</span></div>
              <label className="community-attach-button">파일 선택<input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime,application/pdf" onChange={handleFileSelection} /></label>
            </div>
            <p className="community-attachment-disclosure">첨부파일은 게시글과 함께 누구나 볼 수 있어요.</p>
            {(retainedAttachments.length > 0 || selectedFiles.length > 0) && (
              <div className="community-attachment-grid community-attachment-grid-edit">
                {retainedAttachments.map((item) => (
                  <div className="community-attachment-tile" key={`saved-${item.path}`}>
                    {item.kind === 'image' && item.url ? <img src={item.url} alt={item.name} />
                      : item.kind === 'video' && item.url ? <video src={item.url} muted playsInline />
                        : <div className="community-file-icon">{item.kind === 'file' ? 'PDF' : '미리보기 없음'}</div>}
                    <span title={item.name}>{item.name}</span>
                    <button type="button" aria-label={`${item.name} 첨부 삭제`} disabled={isSaving} onClick={() => setRetainedAttachments((current) => current.filter((file) => file.path !== item.path))}>×</button>
                  </div>
                ))}
                {selectedFiles.map((item, index) => (
                  <div className="community-attachment-tile" key={`${item.file.name}-${index}`}>
                    {item.kind === 'image' && item.previewUrl ? <img src={item.previewUrl} alt={item.file.name} />
                      : item.kind === 'video' && item.previewUrl ? <video src={item.previewUrl} muted playsInline />
                        : <div className="community-file-icon">PDF</div>}
                    <span title={item.file.name}>{item.file.name}</span>
                    <button type="button" aria-label={`${item.file.name} 첨부 삭제`} onClick={() => removeSelectedFile(index)}>×</button>
                  </div>
                ))}
              </div>
            )}
            <div className="community-compose-footer">
              <span>{content.length.toLocaleString('ko-KR')} / 5,000</span>
              {error && <p className="community-error" role="alert">{error}</p>}
            </div>
            <div className="community-inline-actions">
              <button className="community-cancel-button" type="button" disabled={isSaving} onClick={() => setIsComposerOpen(false)}>취소</button>
              <button className="community-submit-button" type="submit" disabled={isSaving}>{isSaving ? (editingPostId ? '수정 중…' : '등록 중…') : editingPostId ? '수정 완료' : '게시글 등록'}</button>
            </div>
          </form>
        </section>
      )}

      <div className="community-board">
        <div className="community-board-topline"><span>팬 커뮤니티</span><span>총 {posts.length.toLocaleString('ko-KR')}개</span></div>
        <nav className="community-categories" aria-label="게시글 카테고리">
          {(['전체', ...categories] as const).map((item) => (
            <button type="button" key={item} className={activeCategory === item ? 'is-active' : ''} aria-pressed={activeCategory === item} onClick={() => { setActiveCategory(item); setSelectedPost(null) }}>{item}</button>
          ))}
        </nav>

        {notice && <p className="community-notice" role="status">{notice}</p>}
        {error && !isComposerOpen && <p className="community-error" role="alert">{error}</p>}

        {selectedPost ? (
          <article className="community-post-detail-inline">
            <button className="community-back-button" type="button" onClick={() => setSelectedPost(null)}>← 목록으로</button>
            <div className="community-detail-title-row"><span className="community-post-category">{selectedPost.category}</span><h2>{selectedPost.title}</h2></div>
            <div className="community-detail-meta"><strong>{selectedPost.author_nickname}</strong><time dateTime={selectedPost.created_at}>{new Date(selectedPost.created_at).toLocaleString('ko-KR')}</time></div>
            {selectedPost.is_owner && <div className="community-owner-actions"><button type="button" onClick={() => handleEditPost(selectedPost)}>내 글 수정</button><button className="community-owner-delete" type="button" disabled={isDeletingPost} onClick={() => void handleDeletePost(selectedPost)}>{isDeletingPost ? '삭제 중…' : '내 글 삭제'}</button></div>}
            <p className="community-detail-content">{selectedPost.content}</p>
            {(selectedPost.attachments || []).length > 0 && (
              <div className="community-detail-attachments">
                <h3>첨부파일</h3>
                <div className="community-attachment-grid">
                  {detailAttachments.map((attachment) => (
                    <div className="community-detail-attachment" key={attachment.path}>
                      {attachment.url && attachment.kind === 'image' ? <button className="community-image-preview-button" type="button" onClick={() => setPreviewImage({ url: attachment.url!, name: attachment.name })} aria-label={`${attachment.name} 이미지 크게 보기`}><img src={attachment.url} alt={attachment.name} /></button>
                        : attachment.url && attachment.kind === 'video' ? <video src={attachment.url} controls playsInline />
                          : attachment.url ? <a className="community-download-file" href={attachment.url} target="_blank" rel="noreferrer">PDF 보기 ↗<span>{attachment.name}</span></a>
                            : <span className="community-file-loading">{attachment.loadFailed ? '첨부파일을 열 수 없어요.' : '첨부파일을 불러오는 중…'}</span>}
                      {attachment.kind !== 'file' && <span title={attachment.name}>{attachment.name}</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}
            <section className="community-comments" aria-labelledby="community-comments-title">
              <h3 id="community-comments-title">댓글 {comments.length.toLocaleString('ko-KR')}</h3>
              {isLoadingComments ? <p className="community-comments-empty">댓글을 불러오는 중이에요…</p> : comments.length === 0 ? <p className="community-comments-empty">첫 댓글을 남겨보세요.</p> : comments.map((comment) => (
                <article className="community-comment" key={comment.id}>
                  <strong>{comment.author_nickname}</strong><time dateTime={comment.created_at}>{new Date(comment.created_at).toLocaleString('ko-KR')}</time>
                  {comment.is_owner && editingCommentId !== comment.id && <div className="community-comment-actions"><button type="button" onClick={() => { setEditingCommentId(comment.id); setEditingCommentDraft(comment.content); setError('') }}>수정</button><button type="button" className="community-comment-delete" disabled={busyCommentId === comment.id} onClick={() => void handleDeleteComment(comment.id)}>{busyCommentId === comment.id ? '처리 중…' : '삭제'}</button></div>}
                  {editingCommentId === comment.id ? <div className="community-comment-edit"><textarea value={editingCommentDraft} onChange={(event) => setEditingCommentDraft(event.target.value)} maxLength={1000} rows={3} aria-label="댓글 수정" /><div><button type="button" disabled={busyCommentId === comment.id} onClick={() => { setEditingCommentId(null); setEditingCommentDraft('') }}>취소</button><button type="button" disabled={!editingCommentDraft.trim() || busyCommentId === comment.id} onClick={() => void handleSaveComment(comment.id)}>{busyCommentId === comment.id ? '저장 중…' : '저장'}</button></div></div> : <p>{comment.content}</p>}
                </article>
              ))}
              <form className="community-comment-form" onSubmit={handleSubmitComment}>
                <textarea value={commentDraft} onChange={(event) => setCommentDraft(event.target.value)} maxLength={1000} rows={3} placeholder={userId ? '댓글을 남겨주세요.' : '댓글을 남기려면 로그인해 주세요.'} aria-label="댓글 내용" />
                <button type="submit" disabled={!commentDraft.trim() || isSavingComment}>{isSavingComment ? '등록 중…' : '댓글 등록'}</button>
              </form>
            </section>
          </article>
        ) : isLoading ? (
          <div className="community-empty">게시글을 불러오는 중이에요…</div>
        ) : visiblePosts.length === 0 ? (
          <div className="community-empty"><span aria-hidden="true">✦</span><h2>{search || activeCategory !== '전체' ? '검색 결과가 없어요' : '아직 올라온 글이 없어요'}</h2><p>첫 글을 올려 팬들과 이야기를 나눠보세요.</p></div>
        ) : (
          <div className="community-post-list">
            {visiblePosts.map((post) => (
              <button className="community-post-row" type="button" key={post.id} onClick={() => void openPost(post)}>
                <span className="community-post-category">{post.category}</span>
                <span className="community-post-main"><strong>{post.title}</strong><span>{post.content.replace(/\s+/g, ' ').slice(0, 110)}</span></span>
                <span className="community-post-meta"><span>{post.author_nickname}</span><time dateTime={post.created_at}>{new Date(post.created_at).toLocaleDateString('ko-KR')}</time></span>
                <span className="community-post-extra">{(post.attachments || []).length > 0 ? `첨부 ${(post.attachments || []).length}` : ''}</span>
                <span className="community-post-arrow" aria-hidden="true">↗</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {!userId && <p className="community-login-note">글을 쓰려면 로그인해 주세요. 게시글은 누구나 읽을 수 있어요.</p>}

      {previewImage && (
        <div className="community-image-lightbox" role="dialog" aria-modal="true" aria-label="첨부 이미지 보기" onClick={() => setPreviewImage(null)}>
          <button className="community-image-lightbox-close" type="button" aria-label="이미지 닫기" onClick={() => setPreviewImage(null)}>×</button>
          <img src={previewImage.url} alt={previewImage.name} onClick={(event) => event.stopPropagation()} />
          <span>{previewImage.name}</span>
        </div>
      )}
    </section>
  )
}

export default Community
