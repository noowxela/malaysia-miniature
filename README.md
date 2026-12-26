# 大马微缩模型

槟城、JB、KLCC、Bukit Jalil 和 Semantan 五个地方的微缩模型，可以转、放大，点一栋楼看名字。

纯静态网页（约 25 MB），没有后端、没有构建步骤，也不需要密钥。要上线的只有 `public/`，做法见 [DEPLOY.md](DEPLOY.md)。

## 在自己电脑上看

```sh
npx wrangler pages dev
```

或者 `python3 -m http.server 8000 -d public`。不能直接双击 html 打开，地图要读旁边的资料文件。

## 资料的日期

上线后资料不会自己更新：

- 道路、建筑：Overture Maps 2026-12-16 版（KLCC 用的是较早整理的一份）
- 屋顶和地面的颜色：2025 到 2026 年的卫星图

## 授权

资料来自别人，公开时必须保留网页里的「数据来源」文字。详细见 [DATA-LICENSES.md](DATA-LICENSES.md)。
