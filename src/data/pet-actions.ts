import { sitePath } from '../lib/paths';

export const PET_CANVAS_WIDTH = 320;
export const PET_CANVAS_HEIGHT = 480;

export const PET_SCRIPT_URLS = [
  sitePath('/pet/pet-actions.js'),
  sitePath('/pet/pet-player.js'),
] as const;

export interface PetAction {
  id: PetActionId;
  labelZh: string;
  labelEn: string;
}

export const PET_ACTION_IDS = [
  'idle',
  'wave',
  'drag',
  'hips',
  'think',
  'happy',
  'sleepy',
  'heart',
  'shy',
  'stretch',
  'nod',
  'shake',
  'peace',
  'bow',
  'giggle',
  'beckon',
  'thumbsup',
  'surprise',
  'goodbye',
  'curious',
  'crossed',
  'wish',
  'relief',
  'cheer',
  'present',
  'coverface',
  'clap',
  'timecheck',
  'hush',
  'pledge',
  'shrug',
  'wink',
  'hairfix',
  'stopwave',
] as const;

export type PetActionId = (typeof PET_ACTION_IDS)[number];

export const PET_ACTIONS: Record<PetActionId, PetAction> = {
  idle: { id: 'idle', labelZh: '待机', labelEn: 'Idle' },
  wave: { id: 'wave', labelZh: '挥手', labelEn: 'Wave' },
  drag: { id: 'drag', labelZh: '拖动反馈', labelEn: 'Drag' },
  hips: { id: 'hips', labelZh: '叉腰', labelEn: 'Hands on Hips' },
  think: { id: 'think', labelZh: '思考', labelEn: 'Think' },
  happy: { id: 'happy', labelZh: '开心', labelEn: 'Happy' },
  sleepy: { id: 'sleepy', labelZh: '困倦', labelEn: 'Sleepy' },
  heart: { id: 'heart', labelZh: '比心', labelEn: 'Heart' },
  shy: { id: 'shy', labelZh: '害羞', labelEn: 'Shy' },
  stretch: { id: 'stretch', labelZh: '伸懒腰', labelEn: 'Stretch' },
  nod: { id: 'nod', labelZh: '点头赞同', labelEn: 'Nod' },
  shake: { id: 'shake', labelZh: '摇头拒绝', labelEn: 'Shake Head' },
  peace: { id: 'peace', labelZh: '双手比耶', labelEn: 'Peace Sign' },
  bow: { id: 'bow', labelZh: '鞠躬致谢', labelEn: 'Bow' },
  giggle: { id: 'giggle', labelZh: '捂嘴偷笑', labelEn: 'Giggle' },
  beckon: { id: 'beckon', labelZh: '招手示意', labelEn: 'Beckon' },
  thumbsup: { id: 'thumbsup', labelZh: '竖拇指点赞', labelEn: 'Thumbs Up' },
  surprise: { id: 'surprise', labelZh: '惊喜回应', labelEn: 'Surprise' },
  goodbye: { id: 'goodbye', labelZh: '挥手告别', labelEn: 'Goodbye' },
  curious: { id: 'curious', labelZh: '歪头好奇', labelEn: 'Curious' },
  crossed: { id: 'crossed', labelZh: '抱臂小傲娇', labelEn: 'Crossed Arms' },
  wish: { id: 'wish', labelZh: '双手合十许愿', labelEn: 'Make a Wish' },
  relief: { id: 'relief', labelZh: '擦汗松口气', labelEn: 'Phew' },
  cheer: { id: 'cheer', labelZh: '握拳加油', labelEn: 'Cheer' },
  present: { id: 'present', labelZh: '伸手介绍', labelEn: 'Present' },
  coverface: { id: 'coverface', labelZh: '捂脸害羞', labelEn: 'Cover Face' },
  clap: { id: 'clap', labelZh: '轻轻鼓掌', labelEn: 'Clap' },
  timecheck: { id: 'timecheck', labelZh: '看时间提醒', labelEn: 'Check Time' },
  hush: { id: 'hush', labelZh: '嘘声示意', labelEn: 'Hush' },
  pledge: { id: 'pledge', labelZh: '轻拍胸口', labelEn: 'Promise' },
  shrug: { id: 'shrug', labelZh: '双手摊开', labelEn: 'Shrug' },
  wink: { id: 'wink', labelZh: '俏皮眨眼', labelEn: 'Wink' },
  hairfix: { id: 'hairfix', labelZh: '整理刘海', labelEn: 'Fix Hair' },
  stopwave: { id: 'stopwave', labelZh: '摆手婉拒', labelEn: 'No Thanks' },
};

/** 左键单击触发的常用轻互动动作池 */
export const PET_CLICK_POOL: readonly PetActionId[] = [
  'wave', 'heart', 'wink', 'happy', 'peace', 'giggle', 'thumbsup', 'curious',
];

export interface PetActionGroup {
  id: string;
  labelZh: string;
  labelEn: string;
  actions: readonly PetActionId[];
}

/** 右键 / 长按菜单动作分组（覆盖全部 34 套正式动作） */
export const PET_ACTION_GROUPS: readonly PetActionGroup[] = [
  {
    id: 'greetings',
    labelZh: '招呼与回应',
    labelEn: 'Greetings & Replies',
    actions: ['wave', 'beckon', 'goodbye', 'bow', 'present', 'nod', 'shake', 'stopwave'],
  },
  {
    id: 'joy',
    labelZh: '开心与互动',
    labelEn: 'Cheerful & Playful',
    actions: ['heart', 'wink', 'happy', 'peace', 'giggle', 'cheer', 'clap', 'thumbsup', 'surprise'],
  },
  {
    id: 'mood',
    labelZh: '情绪与神态',
    labelEn: 'Moods & Expressions',
    actions: ['shy', 'coverface', 'curious', 'crossed', 'think', 'relief', 'shrug', 'hush', 'pledge'],
  },
  {
    id: 'daily',
    labelZh: '日常小动作',
    labelEn: 'Everyday Motions',
    actions: ['idle', 'stretch', 'sleepy', 'hairfix', 'hips', 'wish', 'timecheck', 'drag'],
  },
];
