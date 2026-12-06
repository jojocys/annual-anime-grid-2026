import { Injectable } from '@nestjs/common';
import { Locale } from '@prisma/client';

const DICT: Record<string, Record<Locale, string>> = {
  'auth.invalid_credentials': {
    zh_CN: '邮箱或密码错误',
    zh_TW: '電子郵件或密碼錯誤',
    ja: 'メールアドレスまたはパスワードが正しくありません',
    en: 'Invalid email or password',
  },
  'auth.email_taken': {
    zh_CN: '该邮箱已被注册',
    zh_TW: '該電子郵件已被註冊',
    ja: 'このメールアドレスは既に登録されています',
    en: 'Email already registered',
  },
  'auth.nickname_taken': {
    zh_CN: '昵称已被使用',
    zh_TW: '暱稱已被使用',
    ja: 'ニックネームは既に使用されています',
    en: 'Nickname already taken',
  },
  'common.forbidden': {
    zh_CN: '没有权限',
    zh_TW: '沒有權限',
    ja: '権限がありません',
    en: 'Forbidden',
  },
  'common.not_found': {
    zh_CN: '未找到',
    zh_TW: '未找到',
    ja: '見つかりません',
    en: 'Not found',
  },
  'common.rate_limited': {
    zh_CN: '请求过于频繁,请稍后再试',
    zh_TW: '請求過於頻繁,請稍後再試',
    ja: 'リクエストが多すぎます。しばらくしてから再試行してください',
    en: 'Too many requests',
  },
  'poll.new_account_blocked': {
    zh_CN: '新账号 24 小时内不能参加公开投票',
    zh_TW: '新帳號 24 小時內不能參加公開投票',
    ja: '新規アカウントは 24 時間以内に公開投票に参加できません',
    en: 'New accounts cannot vote in public polls within 24 hours',
  },
  'poll.already_voted': {
    zh_CN: '你已经投过票了',
    zh_TW: '你已經投過票了',
    ja: '既に投票しています',
    en: 'You have already voted',
  },
  'bangumi.state_invalid': {
    zh_CN: 'OAuth state 无效或已过期',
    zh_TW: 'OAuth state 無效或已過期',
    ja: 'OAuth state が無効または期限切れです',
    en: 'OAuth state invalid or expired',
  },
};

@Injectable()
export class I18nService {
  t(key: string, locale: Locale = 'zh_CN'): string {
    return DICT[key]?.[locale] ?? DICT[key]?.zh_CN ?? key;
  }

  /** Parse Accept-Language → Locale enum */
  parseAcceptLanguage(header?: string): Locale {
    if (!header) return 'zh_CN';
    const lang = header.split(',')[0].toLowerCase();
    if (lang.startsWith('zh-tw') || lang.startsWith('zh-hk') || lang.startsWith('zh-hant')) return 'zh_TW';
    if (lang.startsWith('ja')) return 'ja';
    if (lang.startsWith('en')) return 'en';
    return 'zh_CN';
  }
}
