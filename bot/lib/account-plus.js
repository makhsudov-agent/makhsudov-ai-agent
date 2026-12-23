'use strict';
/**
 * Agent hisobi 4.5: account_plus.py amallari ro'yxati, argument filtri va xabar qatorlarini tozalash.
 * Ro'yxat Python tomoni bilan bir xil bo'lishi test bilan tekshiriladi (app/account-plus.test.js).
 */
const READ = ['folders', 'topics', 'thread_read', 'comments', 'find_public', 'resolve_link', 'similar', 'transcribe', 'msg_info', 'msg_link', 'mentions', 'pinned',
  'at_date', 'pulse', 'bot_info', 'inline_query', 'group_info', 'members', 'admin_log', 'join_requests', 'invites',
  'stickers', 'sticker_set', 'sticker_thumbs', 'sticker_search', 'sticker_from', 'gifs', 'stories', 'story_list', 'story_media',
  'media_open', 'media_stop', 'cache_info', 'cloud_list', 'cloud_info', 'file_save', 'save_stop', 'save_retry', 'search_all', 'settings_get', 'privacy_get', 'sessions', 'blocked', 'username_check', 'files_state',
  'emoji_files', 'poll_votes', 'stats', 'stats_graph', 'stats_message', 'photo_text', 'privacy_people'];
const WRITE = ['folder_save', 'folder_delete', 'folder_add', 'folder_remove', 'folder_order', 'topic_create', 'topic_edit', 'join', 'join_invite', 'draft_save',
  'autodelete', 'send_rich', 'edit_rich', 'button_press', 'inline_send', 'dice', 'save_message', 'unpin_all', 'clear_history', 'create_group', 'create_channel',
  'edit_chat', 'leave_chat', 'delete_chat', 'member_kick', 'member_ban', 'member_mute', 'member_free', 'member_promote', 'member_demote', 'members_add', 'chat_rights',
  'slowmode', 'group_toggle', 'request_answer', 'invite_create', 'invite_revoke', 'sticker_send', 'sticker_fave', 'sticker_add', 'sticker_remove', 'gif_save',
  'cache_clear', 'cache_limit', 'cloud_delete', 'cloud_move', 'forward_to', 'profile_save', 'username_save', 'privacy_set', 'session_end', 'sessions_ttl', 'unblock', 'notify_set', 'default_ttl', 'account_ttl',
  'profile_photo', 'profile_photo_delete', 'files_send', 'files_cancel', 'files_retry',
  'react_custom', 'poll_send', 'poll_add', 'todo_send', 'todo_mark', 'todo_add', 'privacy_people_set'];
const PLUS_TOOLS = Object.fromEntries([...READ.map((n) => [n, 'read']), ...WRITE.map((n) => [n, 'write'])]);

const KEYS = ['kind', 'limit', 'offset', 'msgId', 'msgIds', 'query', 'hours', 'title', 'about', 'aboutChanged', 'folder', 'flags', 'peers', 'order', 'thread', 'around', 'beforeId',
  'closed', 'link', 'invite', 'date', 'since', 'forum', 'text', 'markup', 'replyTo', 'quote', 'quoteOffset', 'silent', 'whenOnline', 'schedule', 'noPreview', 'emoji', 'period',
  'revoke', 'remove', 'row', 'col', 'label', 'bot', 'queryId', 'resultId', 'user', 'users', 'rights', 'rank', 'can', 'seconds', 'key', 'on', 'uses', 'doc', 'docs', 'set', 'story',
  'dropAuthor', 'dropCaptions', 'first', 'last', 'username', 'birthdayChanged', 'day', 'month', 'year', 'value', 'session', 'preview', 'file', 'files', 'names', 'job', 'asFile', 'spoiler',
  'question', 'options', 'option', 'correct', 'quiz', 'multiple', 'publicVoters', 'openAnswers', 'noRevote', 'shuffle', 'hideResults', 'closeIn', 'explanation', 'after',
  'items', 'append', 'complete', 'token', 'dark', 'allow', 'deny'];
const LONG = { files: 1000, names: 200, options: 400, items: 400 }; // ro'yxatdagi matn chegarasi (qolganlari 80)

const plain = (v) => ['string', 'number', 'boolean'].includes(typeof v);
/** Faqat tanish kalitlar; qiymat: oddiy, oddiylar ro'yxati yoki bir qavatli {kalit: true/false}. */
function plusArgs(args) {
  const out = {};
  for (const k of KEYS) {
    const v = args?.[k];
    if (typeof v === 'string') out[k] = v.slice(0, 20000);
    else if (plain(v)) out[k] = v;
    else if (Array.isArray(v)) out[k] = v.filter(plain).slice(0, 200).map((x) => (typeof x === 'string' ? x.slice(0, LONG[k] || 80) : x));
    else if (v && typeof v === 'object') out[k] = Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === 'boolean').slice(0, 40));
  }
  return out;
}

/**
 * Xabar qatori UI uchun. Bezak (entities) offsetlari asl matnga bog'liq: matnda sir topilmasa u o'zgarmay ketadi,
 * topilsa matn yashiriladi va bezak tashlanadi (noto'g'ri joyga tushib qolmasin).
 */
function createMessageCleaner({ mask, clean, cleanText }) {
  return (x) => {
    const raw = String(x.text || '');
    const keep = Array.isArray(x.entities) && x.entities.length && mask(raw) === raw;
    const { entities, ...rest } = x;
    return { ...rest, from_name: clean(x.from_name), username: clean(x.username), text: keep ? raw : cleanText(raw), reply_text: clean(x.reply_text), file_name: clean(x.file_name),
      ...(keep ? { entities } : {}), ...(x.fwd_name !== undefined ? { fwd_name: clean(x.fwd_name) } : {}), ...(x.author !== undefined ? { author: clean(x.author) } : {}),
      ...(x.av ? { av: { ...x.av, ...(x.av.title ? { title: mask(x.av.title) } : {}), ...(x.av.performer ? { performer: mask(x.av.performer) } : {}) } } : {}),
      ...(x.poll?.question ? { poll: { ...x.poll, question: mask(x.poll.question), solution: mask(x.poll.solution || ''), answers: (x.poll.answers || []).map((a) => ({ ...a, text: mask(a.text) })) } } : {}),
      ...(x.todo?.items ? { todo: { ...x.todo, title: mask(x.todo.title), items: x.todo.items.map((i) => ({ ...i, text: mask(i.text), ...(i.by ? { by: clean(i.by) } : {}) })) } } : {}),
      ...(x.quote ? { quote: mask(x.quote) } : {}), ...(x.web ? { web: Object.fromEntries(Object.entries(x.web).map(([k, v]) => [k, typeof v === 'string' ? mask(v) : v])) } : {}) };
  };
}

module.exports = { PLUS_TOOLS, plusArgs, createMessageCleaner };
