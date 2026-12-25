// DemoMode: a realistic sample inbox that works with no tokens at all.
// Everything here lives in memory on the server. Demo replies are never sent anywhere.
import { waWindowState } from './map.js';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

function attachment(type, url, name, mime, size) {
  return { type, url, name, mime, size };
}

function seedChats(now) {
  const at = (offsetMs) => new Date(now - offsetMs).toISOString();

  const maya = {
    id: 'demo-wa-maya',
    platform: 'whatsapp',
    name: 'Maya Patel',
    username: '+91 98200 41128',
    unreadCount: 2,
    lastInboundAt: at(5 * MIN),
    messages: [
      {
        id: 'demo-m-1',
        direction: 'in',
        senderName: 'Maya Patel',
        text: 'Hi! My order #4821 arrived today and one of the mugs is cracked. Can you help?',
        attachment: null,
        createdAt: at(52 * MIN)
      },
      {
        id: 'demo-m-2',
        direction: 'out',
        senderName: 'You',
        text: "Hi Maya, sorry about that! Please send a photo of the crack and we'll sort out a replacement.",
        attachment: null,
        createdAt: at(47 * MIN)
      },
      {
        id: 'demo-m-3',
        direction: 'in',
        senderName: 'Maya Patel',
        text: "Here you go — it's chipped near the rim.",
        attachment: attachment('image', '/demo/mug.jpg', 'mug.jpg', 'image/jpeg', 46804),
        createdAt: at(9 * MIN)
      },
      {
        id: 'demo-m-4',
        direction: 'in',
        senderName: 'Maya Patel',
        text: 'Can I get a replacement, or should I ask for a refund?',
        attachment: null,
        createdAt: at(5 * MIN)
      }
    ]
  };

  const aarav = {
    id: 'demo-tg-aarav',
    platform: 'telegram',
    name: 'Aarav Mehta',
    username: '@aarav_mehta',
    unreadCount: 1,
    lastInboundAt: at(14 * MIN),
    messages: [
      {
        id: 'demo-m-11',
        direction: 'in',
        senderName: 'Aarav Mehta',
        text: 'Hey! Can OneInbox show several Telegram groups in the same inbox?',
        attachment: null,
        createdAt: at(62 * MIN)
      },
      {
        id: 'demo-m-12',
        direction: 'out',
        senderName: 'You',
        text: 'Yes. Add the bot to any group and each group shows up as its own chat.',
        attachment: null,
        createdAt: at(58 * MIN)
      },
      {
        id: 'demo-m-13',
        direction: 'in',
        senderName: 'Aarav Mehta',
        text: 'Great. And WhatsApp goes through the official Cloud API, right?',
        attachment: null,
        createdAt: at(14 * MIN)
      }
    ]
  };

  const hikers = {
    id: 'demo-tg-hikers',
    platform: 'telegram',
    name: 'Weekend Hikers',
    username: '@weekend_hikers',
    unreadCount: 3,
    lastInboundAt: at(22 * MIN),
    messages: [
      {
        id: 'demo-m-21',
        direction: 'in',
        senderName: 'Priya Nair',
        text: 'Sunrise at the ridge was unreal. Photo from today!',
        attachment: attachment('image', '/demo/trail.jpg', 'ridge-sunrise.jpg', 'image/jpeg', 165692),
        createdAt: at(28 * MIN)
      },
      {
        id: 'demo-m-22',
        direction: 'in',
        senderName: 'Tom Becker',
        text: 'Adding this to the calendar for next month.',
        attachment: null,
        createdAt: at(24 * MIN)
      },
      {
        id: 'demo-m-23',
        direction: 'in',
        senderName: 'Tom Becker',
        text: 'Who is bringing the coffee? ☕',
        attachment: null,
        createdAt: at(22 * MIN)
      }
    ]
  };

  const ravi = {
    id: 'demo-wa-ravi',
    platform: 'whatsapp',
    name: 'Ravi (Courier)',
    username: '+91 99870 22145',
    unreadCount: 1,
    lastInboundAt: at(118 * MIN),
    messages: [
      {
        id: 'demo-m-31',
        direction: 'in',
        senderName: 'Ravi (Courier)',
        text: 'Your parcel is at the front door. Photo attached.',
        attachment: attachment('image', '/demo/parcel.jpg', 'parcel.jpg', 'image/jpeg', 149439),
        createdAt: at(125 * MIN)
      },
      {
        id: 'demo-m-32',
        direction: 'out',
        senderName: 'You',
        text: 'Perfect, thank you!',
        attachment: null,
        createdAt: at(120 * MIN)
      },
      {
        id: 'demo-m-33',
        direction: 'in',
        senderName: 'Ravi (Courier)',
        text: 'No problem 👍',
        attachment: null,
        createdAt: at(118 * MIN)
      }
    ]
  };

  const weekly = {
    id: 'demo-tg-weekly',
    platform: 'telegram',
    name: 'Design Weekly',
    username: '@designweekly',
    unreadCount: 0,
    lastInboundAt: at(5 * HOUR),
    messages: [
      {
        id: 'demo-m-41',
        direction: 'in',
        senderName: 'Design Weekly',
        text: 'Issue #42 is out: six small UI details that make chat apps feel fast.',
        attachment: null,
        createdAt: at(5 * HOUR)
      }
    ]
  };

  const northwind = {
    id: 'demo-wa-northwind',
    platform: 'whatsapp',
    name: 'Northwind Supply',
    username: '+1 415 555 0182',
    unreadCount: 0,
    lastInboundAt: at(3 * HOUR),
    messages: [
      {
        id: 'demo-m-51',
        direction: 'in',
        senderName: 'Northwind Supply',
        text: 'Good morning! Here is the revised invoice for September.',
        attachment: attachment('file', '/demo/invoice-2041.pdf', 'invoice-2041.pdf', 'application/pdf', 1315),
        createdAt: at(3 * HOUR)
      },
      {
        id: 'demo-m-52',
        direction: 'out',
        senderName: 'You',
        text: "Thanks! I'll send it to accounts and confirm by Friday.",
        attachment: null,
        createdAt: at(170 * MIN)
      }
    ]
  };

  // Last customer message was over 24 hours ago, so Meta's reply window is closed.
  const daniel = {
    id: 'demo-wa-daniel',
    platform: 'whatsapp',
    name: 'Daniel Okafor',
    username: '+234 803 555 0117',
    unreadCount: 0,
    lastInboundAt: at(51 * HOUR),
    messages: [
      {
        id: 'demo-m-61',
        direction: 'in',
        senderName: 'Daniel Okafor',
        text: 'Hey, is the bulk price still open for 50 units?',
        attachment: null,
        createdAt: at(51 * HOUR)
      },
      {
        id: 'demo-m-62',
        direction: 'out',
        senderName: 'You',
        text: 'Let me check with the team and get back to you.',
        attachment: null,
        createdAt: at(50 * HOUR)
      }
    ]
  };

  return [maya, aarav, hikers, ravi, weekly, northwind, daniel];
}

const PREVIEW_BY_ATTACHMENT = { image: 'Photo', file: 'File' };

function previewText(lastMessage) {
  if (!lastMessage) return '';
  const body = (lastMessage.text || '').trim();
  if (body) return body;
  if (lastMessage.attachment) {
    if (lastMessage.attachment.type === 'file' && lastMessage.attachment.name) return lastMessage.attachment.name;
    return PREVIEW_BY_ATTACHMENT[lastMessage.attachment.type] || 'Attachment';
  }
  return '';
}

export function createDemoInbox({ now = Date.now() } = {}) {
  const chats = seedChats(now);
  let counter = 0;

  function sortedMessages(chat) {
    return [...chat.messages].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  }

  function toListItem(chat) {
    const last = sortedMessages(chat).at(-1) || null;
    return {
      id: chat.id,
      platform: chat.platform,
      name: chat.name,
      username: chat.username,
      unreadCount: chat.unreadCount,
      demo: true,
      lastMessage: last
        ? {
            text: last.text || '',
            direction: last.direction,
            attachmentType: last.attachment?.type || null,
            attachmentName: last.attachment?.name || null,
            createdAt: last.createdAt,
            senderName: last.senderName
          }
        : null
    };
  }

  function list(query = '') {
    const q = String(query || '').trim().toLowerCase();
    const items = chats
      .filter((chat) => {
        if (!q) return true;
        if (chat.name.toLowerCase().includes(q)) return true;
        if ((chat.username || '').toLowerCase().includes(q)) return true;
        return chat.messages.some((m) => (m.text || '').toLowerCase().includes(q));
      })
      .map(toListItem);
    items.sort((a, b) => Date.parse(b.lastMessage?.createdAt || 0) - Date.parse(a.lastMessage?.createdAt || 0));
    return items;
  }

  function get(id) {
    return chats.find((chat) => chat.id === id) || null;
  }

  function getMessages(id) {
    const chat = get(id);
    return chat ? sortedMessages(chat).map((m) => ({ ...m, simulated: true })) : null;
  }

  function markRead(id) {
    const chat = get(id);
    if (chat) chat.unreadCount = 0;
    return Boolean(chat);
  }

  function windowState(id, nowMs = Date.now()) {
    const chat = get(id);
    if (!chat || chat.platform !== 'whatsapp') return null;
    return waWindowState(chat.lastInboundAt, nowMs);
  }

  function addOutgoing(id, { text, attachment = null }) {
    const chat = get(id);
    if (!chat) return null;
    counter += 1;
    const message = {
      id: `demo-new-${Date.now()}-${counter}`,
      direction: 'out',
      senderName: 'You',
      text: text || '',
      attachment: attachment || null,
      createdAt: new Date().toISOString(),
      simulated: true
    };
    chat.messages.push(message);
    return message;
  }

  return { list, get, getMessages, markRead, windowState, addOutgoing, chats };
}
