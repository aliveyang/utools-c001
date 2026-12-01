function svg(label, color = '#3b82f6', width = 800, height = 500) {
  const text = String(label || '').replace(/[<>&]/g, '')
  const markup = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">' +
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="' + color + '"/><stop offset="1" stop-color="#111827"/></linearGradient></defs>' +
    '<rect width="100%" height="100%" fill="url(#g)"/>' +
    '<text x="50%" y="50%" fill="#ffffff" font-family="sans-serif" font-size="' + Math.round(width / 12) +
    '" text-anchor="middle" dominant-baseline="middle">' + text + '</text></svg>'
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup)
}

const now = Math.floor(Date.now() / 1000)

export const avatar = svg('酷友', '#2563eb', 120, 120)
export const cover = svg('封面', '#0f766e', 900, 360)

export const feed = {
  id: '75303186',
  uid: '2197288',
  username: '酷安小编',
  displayUsername: '酷安小编',
  userAvatar: avatar,
  entityType: 'feed',
  entityTemplate: 'feed',
  feedType: 'feed',
  message_title: 'C001 桌面浏览预览：这是一条动态标题',
  message: '<p>这是用于开发预览的 <a href="/t/%E9%85%B7%E5%AE%89">#酷安#</a> 动态，包含 <b>粗体</b>、<i>斜体</i> 与 <a href="https://www.coolapk.com/feed/75303186">站内链接</a>。</p><p>第二段文本用于检查富文本清洗、换行与链接点击。脚本与 iframe 应被移除。</p>',
  pic: svg('封面图', '#7c3aed'),
  picArr: [svg('图 1', '#2563eb'), svg('图 2', '#0f766e'), svg('图 3', '#b45309')],
  likenum: '1029',
  replynum: '151',
  forwardnum: '29',
  favnum: '116',
  dateline: now - 3600,
  deviceTitle: 'Android',
  userAction: { like: 0, favorite: 0, follow: 0, collect: 0, followAuthor: 0, authorFollowYou: 0 },
  relationRows: [{ title: '酷周报', url: '/page?url=V8_JINRI_WEEKLYREPORT', logo: svg('周报', '#be123c', 96, 96) }],
  userInfo: { uid: '2197288', username: '酷安小编', userAvatar: avatar, level: 10 },
}

export const feedDetail = {
  ...feed,
  message: feed.message + '<p>补充：这是一段更长的正文，用于测试详情面板滚动。投票与评论预览见下方。</p>',
  vote: {
    id: 'v1',
    message_title: '你更喜欢哪种桌面布局？',
    total_vote_num: 100,
    total_comment_num: 12,
    options: [
      { id: 'o1', title: '三栏布局', total_select_num: 62, status: 0, color: '#2563eb' },
      { id: 'o2', title: '双栏布局', total_select_num: 38, status: 0, color: '#0f766e' },
    ],
  },
  replyRows: [],
  topReplyRows: [],
  replyRowsMore: 0,
}

export const replies = [
  {
    id: 'r1',
    uid: 'u2',
    username: '回复者甲',
    userAvatar: svg('甲', '#7c3aed', 96, 96),
    message: '<p>第一条评论，用于验证富文本与回复树。</p>',
    dateline: now - 900,
    likenum: '12',
    replynum: '2',
    userAction: { like: 0 },
    replyRowsMore: 0,
    replyRows: [
      {
        id: 'r1-1',
        uid: 'u3',
        username: '回复者乙',
        userAvatar: svg('乙', '#b45309', 96, 96),
        message: '<p>楼中楼回复。</p>',
        dateline: now - 600,
        likenum: '3',
        replynum: '0',
        userAction: { like: 0 },
        replyRows: [],
        replyRowsMore: 0,
      },
    ],
  },
  {
    id: 'r2',
    uid: 'u4',
    username: '回复者丙',
    userAvatar: svg('丙', '#0f766e', 96, 96),
    message: '<p>第二条评论，包含 <a href="https://www.coolapk.com/feed/75303186">链接</a>。</p>',
    dateline: now - 300,
    likenum: '5',
    replynum: '0',
    userAction: { like: 1 },
    replyRows: [],
    replyRowsMore: 0,
  },
]

export const cardIconLinks = {
  entityType: 'card',
  entityTemplate: 'iconLinkGridCard',
  entityId: 'card-1',
  title: '',
  entities: [
    { entityType: 'iconLink', title: '周榜', url: '/page?url=V15_DONGTAI_TOP', pic: svg('周榜', '#2563eb', 96, 96) },
    { entityType: 'iconLink', title: '月榜', url: '/page?url=V15_DONGTAI_TOPMONTH', pic: svg('月榜', '#0f766e', 96, 96) },
    { entityType: 'iconLink', title: '酷图榜', url: '/page?url=V10_KUTU_TOP', pic: svg('酷图', '#b45309', 96, 96) },
  ],
}

export const cardImages = {
  entityType: 'card',
  entityTemplate: 'imageSquareScrollCard',
  entityId: 'card-2',
  title: '推荐阅读',
  entities: [
    { entityType: 'image_1', title: '推荐的动态', url: '/feed/75303186', pic: svg('推荐', '#7c3aed') },
    { entityType: 'image_1', title: '另一条动态', url: '/feed/75303187', pic: svg('另一条', '#be123c') },
  ],
}

export const homeFeed = [cardImages, feed, { ...feed, id: '75303187', message_title: '第二条动态', message: '<p>第二条动态的正文。</p>', picArr: [] }, cardIconLinks]

export const searchFeed = [
  { ...feed, id: '75304001', message_title: '搜索结果一', message: '<p>搜索命中的动态。</p>' },
  { ...feed, id: '75304002', message_title: '搜索结果二', message: '<p>另一条搜索命中。</p>', picArr: [] },
]

export const userSearch = [
  { uid: '12202', username: '酷安小编', displayUsername: '酷安小编', userAvatar: avatar, entityType: 'user', bio: '简介' },
  { uid: '12203', username: '酷友乙', displayUsername: '酷友乙', userAvatar: svg('乙', '#0f766e', 96, 96), entityType: 'user', bio: '简介' },
]

export const apkSearch = [
  {
    id: '3454', title: '微信', entityType: 'apk', logo: svg('微信', '#16a34a', 120, 120),
    apkname: 'com.tencent.mm', apkversionname: '8.0.80', apkversioncode: '3220', apksize: '273.1M', url: '/apk/com.tencent.mm',
  },
]

export const topicSearch = [
  { id: '27234', title: '黑鲨游戏手机', entityType: 'topic', url: '/t/%E9%BB%91%E9%B2%A8%E6%B8%B8%E6%88%8F%E6%89%8B%E6%9C%BA', logo: svg('黑鲨', '#b45309', 120, 120) },
]

export const userSpace = {
  uid: '2197288',
  username: '酷安小编',
  displayUsername: '酷安小编',
  userAvatar: avatar,
  cover,
  bio: '哪里有需要，我就在哪里！',
  fans: 11490,
  follow: 4,
  feed: 673,
  isFollow: 0,
  level: 10,
  experience: 916310,
  next_level_experience: 1000000,
}

export const userFeeds = [feed, { ...feed, id: '75303188', message_title: '用户主页动态', message: '<p>用户主页里的另一条动态。</p>', picArr: [] }]

export const apkDetail = {
  id: '3454',
  title: '微信',
  logo: svg('微信', '#16a34a', 120, 120),
  apkname: 'com.tencent.mm',
  apkversionname: '8.0.80',
  apkversioncode: '3220',
  apksize: '273.1M',
  lastupdate: now - 86400,
  changelog: '<p>1. 修复已知问题；2. 优化体验。</p>',
  description: '<p>微信是一款常用的通讯应用。</p>',
}

export const apkComments = [
  { ...feed, id: 'apk-c1', message_title: '', message: '<p>应用评论一。</p>', picArr: [] },
  { ...feed, id: 'apk-c2', message_title: '', message: '<p>应用评论二。</p>', picArr: [] },
]

export const topicDetail = {
  id: '27234',
  title: '黑鲨游戏手机',
  logo: svg('黑鲨', '#b45309', 120, 120),
  tpic: svg('黑鲨', '#b45309', 600, 300),
  message: '<p>黑鲨游戏手机话题简介。</p>',
  follow: '12.3万',
  url: '/t/%E9%BB%91%E9%B2%A8%E6%B8%B8%E6%88%8F%E6%89%8B%E6%9C%BA',
  selectedTab: 'lastupdate_desc',
  tabList: [
    { title: '品种', url: '#/mock/tagList', page_name: 'Top' },
    { title: '最近回复', url: '#/mock/feedList?listType=lastupdate_desc', page_name: 'lastupdate_desc' },
    { title: '最新发布', url: '#/mock/feedList?listType=dateline_desc', page_name: 'dateline_desc' },
  ],
}

export const productDetail = {
  id: 'p1',
  title: '手机',
  logo: svg('手机', '#2563eb', 120, 120),
  message: '<p>数码吧简介。</p>',
  selectedTab: 'feed',
  tabList: [
    { title: '参数', url: '/page?url=/mock/product/main', page_name: 'main' },
    { title: '讨论', url: '/page?url=/mock/product/feed', page_name: 'feed' },
    { title: '点评', url: '/page?url=/mock/product/rating', page_name: 'rating' },
  ],
}

export const topicTabs = [
  { key: 'topic:0', title: '推荐' },
  { key: 'topic:1', title: '热门' },
  { key: 'topic:2', title: '数码' },
]

export const productTabs = [
  { key: 'product:0', title: '热门' },
  { key: 'product:1', title: '手机' },
  { key: 'product:2', title: '平板' },
]
