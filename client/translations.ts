import { defineTranslations } from "@getpaseo/plugin/client";

const resources = {
  en: {
    settings: {
      title: "Auto Profile",
      loadError: "Unable to load Auto Profile",
      loading: "Loading Auto Profile…",
      enabledLabel: "Apply a default profile to new chats",
      enabledHint: "Applies to new chats. Manual model or profile selections take precedence.",
      defaultProfile: "Default profile",
      lastSelectedProfile: "Last manually selected profile",
      deletedDefaultHint: "The selected profile was deleted. Choose another profile; no default profile is currently applied.",
      rememberedProfileHint: "Remembered profile: {{name}}",
      noRememberedProfile: "No profile remembered",
      rememberedProfileDeleted: "The remembered profile was deleted",
      noRecord: "None yet",
      saveError: "Save failed",
    },
    composer: {
      title: "Profile",
      errorTitle: "Profile: {{message}}",
      noProfile: "No profile",
      noProfileDescription: "Do not inject a profile's system prompt",
      deletedProfileError: "Profile deleted. Choose another profile.",
    },
    activeProfile: {
      title: "Profile: {{name}}",
      source: "Source: {{source}}",
      sources: { default: "Default", manual: "Manual", builtin: "Built-in", none: "None" },
      promptNote: "Profile prompts apply only when a chat is created.",
    },
    profileDeleted: "Profile deleted",
    stateSubscriptionClosed: "Profile state subscription closed",
    command: {
      openSettings: "Auto Profile: Open settings",
      profileKeyword: "profile",
      settingsKeyword: "settings",
      autoProfileKeyword: "auto profile",
    },
  },
  "zh-CN": {
    settings: {
      title: "自动配置",
      loadError: "无法读取自动配置",
      loading: "正在读取自动配置…",
      enabledLabel: "新建会话默认注入配置文件",
      enabledHint: "仅应用于新建聊天；手动选择其他模型或配置文件时遵循当前选择。",
      defaultProfile: "默认配置文件",
      lastSelectedProfile: "上次主动选择的配置文件",
      deletedDefaultHint: "指定配置文件已删除，请重新选择；当前不会注入默认配置。",
      rememberedProfileHint: "当前记忆：{{name}}",
      noRememberedProfile: "当前尚无记录",
      rememberedProfileDeleted: "记忆的配置文件已删除",
      noRecord: "暂无记录",
      saveError: "保存失败",
    },
    composer: {
      title: "配置文件",
      errorTitle: "配置文件：{{message}}",
      noProfile: "无配置",
      noProfileDescription: "不注入配置文件的提示词",
      deletedProfileError: "配置文件已删除，请重新选择",
    },
    activeProfile: {
      title: "配置文件：{{name}}",
      source: "来源：{{source}}",
      sources: { default: "默认", manual: "手动选择", builtin: "内置选择器", none: "无" },
      promptNote: "配置提示词仅在创建会话时生效。",
    },
    profileDeleted: "配置文件已删除",
    stateSubscriptionClosed: "配置文件状态订阅已关闭",
    command: {
      openSettings: "自动配置：打开设置",
      profileKeyword: "配置文件",
      settingsKeyword: "设置",
      autoProfileKeyword: "自动配置",
    },
  },
} as const;

export const messages = defineTranslations({ resources });

// Keywords are strings in Paseo, so keep both languages searchable.
export const commandKeywords = [
  "auto-profile",
  ...Object.values(resources).flatMap(({ command }) => [
    command.profileKeyword, command.settingsKeyword, command.autoProfileKeyword,
  ]),
];
