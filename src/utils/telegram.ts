import { $fetch } from 'ofetch';
import * as cheerio from 'cheerio';
import type { Cheerio, CheerioAPI } from 'cheerio';
import { LRUCache } from 'lru-cache';

export interface TelegramPost {
  id: string | undefined;
  type: 'text' | 'service';
  datetime: string | undefined;
  html: string;
  text: string;
  images: string[];
}

// 内存缓存：最多存 5 个频道，每条缓存有效 10 分钟
// 这样每次有人访问博客，不会都去爬一次 Telegram，大大降低延迟
const cache = new LRUCache<string, TelegramPost[]>({
  max: 5,
  ttl: 10 * 60 * 1000, // 10 分钟
});

function modifyHTMLContent($: CheerioAPI, content: Cheerio<any>) {
  $(content).find('.emoji')?.removeAttr('style');
  $(content).find('a')?.each((_index, a) => {
    $(a)?.attr('title', $(a)?.text())?.removeAttr('onclick');
    $(a)?.attr('target', '_blank');
    $(a)?.addClass('text-[var(--primary)] hover:underline transition');
  });
  return content;
}

function getPost($: CheerioAPI, item: Cheerio<any> | undefined, channel: string): TelegramPost {
  item = item ? $(item).find('.tgme_widget_message') : $('.tgme_widget_message');
  const content = $(item).find('.js-message_reply_text')?.length > 0
    ? modifyHTMLContent($, $(item).find('.tgme_widget_message_text.js-message_text'))
    : modifyHTMLContent($, $(item).find('.tgme_widget_message_text'));

  const id = $(item).attr('data-post')?.replace(new RegExp(`${channel}/`, 'i'), '');

  // Extract images using wsrv.nl proxy to bypass Telegram hotlink protection
  const images = ($(item).find('.tgme_widget_message_photo_wrap')?.map((_index, photo) => {
    const style = $(photo).attr('style');
    const url = style?.match(/url\(["'](.*?)["']/)?.[1];
    return url ? `https://wsrv.nl/?url=${encodeURIComponent(url)}&w=800` : null;
  })?.get().filter(Boolean) || []) as string[];

  return {
    id,
    type: $(item).attr('class')?.includes('service_message') ? 'service' : 'text',
    datetime: $(item).find('.tgme_widget_message_date time')?.attr('datetime'),
    html: content?.html() || '',
    text: content?.text() || '',
    images,
  };
}

export async function fetchTelegramChannel(channel: string, timeout = 8000): Promise<TelegramPost[]> {
  // 命中缓存直接返回，不用再爬 Telegram
  const cached = cache.get(channel, { noDeleteOnStaleGet: true });
  if (cached) {
    return cached;
  }

  const url = `https://t.me/s/${channel}`;
  try {
    const html = await $fetch<string>(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
      retry: 0,
      timeout,
    });

    const $ = cheerio.load(html, {}, false);
    const posts = $('.tgme_channel_history .tgme_widget_message_wrap')?.map((_index, item) => {
      return getPost($, $(item), channel);
    })?.get()?.reverse().filter(post => post.type === 'text' && post.id && (post.html || post.images.length > 0));

    // 存入缓存
    cache.set(channel, posts);
    return posts;
  } catch (err) {
    console.error("Failed to fetch telegram channel", err);
    return cache.peek(channel, { allowStale: true }) ?? [];
  }
}
