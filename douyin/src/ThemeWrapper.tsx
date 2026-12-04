import { ConfigProvider, theme, App } from "antd";
import zhCN from "antd/locale/zh_CN";
import { useState, useEffect, useMemo } from "react";
import DouyinApp from "./components/DouyinApp";
import { useFontSizeStore } from "./store/fontSize";

const getTheme = () => {
  return (
    document.body.getAttribute("data-vscode-theme-kind") === "vscode-light"
  );
};

const ThemeWrapper = () => {
  const [isLightTheme, setIsLightTheme] = useState(getTheme());
  const fontSize = useFontSizeStore((state) => state.fontSize);

  useEffect(() => {
    document.documentElement.style.setProperty(
      "--app-font-size",
      `${fontSize}px`
    );
  }, [fontSize]);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsLightTheme(getTheme());
    });

    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["data-vscode-theme-kind"],
    });

    return () => observer.disconnect();
  }, []);

  const antdTheme = useMemo(
    () => ({
      // 抖音界面固定深色风格：浅色主题下使用 defaultAlgorithm 会让控件整体发灰，
      // 且前景色跟随 VS Code 变量会变成深色字，压在深色背景上几乎看不清
      algorithm: theme.darkAlgorithm,
      token: {
        fontSize: fontSize,
        fontSizeSM: 13,
        colorBorderSecondary: "rgba(255,255,255,0.12)",
        colorText: "rgba(255,255,255,0.88)",
        colorTextDescription: "rgba(255,255,255,0.45)",
        colorTextSecondary: "rgba(255,255,255,0.65)",
        colorBorder: "rgba(255,255,255,0.12)",
        colorSplit: "rgba(255,255,255,0.08)",
        colorLink: "#fe2c55",
        colorLinkHover: "#ff6b81",
        colorIcon: "rgba(255,255,255,0.75)",
        colorIconHover: "#fff",
        borderRadius: 10,
      },
      components: {
        Card: {
          colorBgContainer: "transparent",
          padding: 10,
          paddingLG: 10,
        },
        Drawer: {
          colorBgElevated: "transparent",
        },
      },
    }),
    [fontSize]
  );

  return (
    <ConfigProvider theme={antdTheme} locale={zhCN}>
      <App>
        <main className={isLightTheme ? "" : "dark"}>
          <DouyinApp />
        </main>
      </App>
    </ConfigProvider>
  );
};

export default ThemeWrapper;
