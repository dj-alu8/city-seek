# 台北地圖的照片觀察紀錄

這裡記錄看照片得到的建築外觀：外牆顏色、開窗方式、入口、招牌位置與屋頂。照片檔不在這個儲存庫，遊戲也不使用照片畫面。

- `photos.json`：參考的照片、作者、授權與來源。
- `<照片>.analysis.json`：該照片得到的外觀。空陣列表示只作為輔助，由其他紀錄的 `basedOn` 引用。
- 照片沒拍到的面沿用看得到的面，屬於推測。
- 店名與招牌不取自照片，大樓與學校的名稱除外。

修改後依序執行：

```
python -X utf8 tools/image-analysis/analyze.py --map maps/taipei-demo --manifest tools/image-analysis/observations/taipei-demo/photos.json
npm run map:taipei
```

## 參考照片

都來自 Wikimedia Commons。

| 照片 | 作者 | 授權 | 拍攝日期 |
|---|---|---|---|
| [commons-102019889](https://commons.wikimedia.org/wiki/File:KDM_Hotel_20210321.jpg) | Solomon203 | CC BY-SA 4.0 | 2021-03-21 |
| [commons-109637993](https://commons.wikimedia.org/wiki/File:Mega_Holdings_Building_20210829.jpg) | 玄史生 | CC0 | 2021-08-29 |
| [commons-131140434](https://commons.wikimedia.org/wiki/File:NTUT_Xinsheng_South_Road_side_and_Taiwan_Taxi_Corp_TDA-8995_20230425.jpg) | KClinla | CC BY-SA 4.0 | 2023-04-25 |
| [commons-14512000](https://commons.wikimedia.org/wiki/File:Securities_and_Futures_Building,_Taipei_City_20110307.jpg) | Solomon203 | CC BY-SA 3.0 | 2011-03-07 |
| [commons-146641289](https://commons.wikimedia.org/wiki/File:Mega_Holdings_Building_20210829_(cropped).jpg) | 玄史生 | CC0 | 2021-08-29 |
| [commons-163171741](https://commons.wikimedia.org/wiki/File:ROC-FSC-SFB_main_entrance_closed_20250404.jpg) | Solomon203 | CC BY-SA 4.0 | 2025-04-04 |
| [commons-169340235](https://commons.wikimedia.org/wiki/File:%E5%9C%8B%E7%AB%8B%E8%87%BA%E5%8C%97%E7%A7%91%E6%8A%80%E5%A4%A7%E5%AD%B8%E7%AC%AC%E4%B8%80%E6%95%99%E5%AD%B8%E5%A4%A7%E6%A8%93_20250706.jpg) | 阿道 | CC BY-SA 4.0 | 2025-07-06 |
| [commons-169340274](https://commons.wikimedia.org/wiki/File:%E5%9C%8B%E7%AB%8B%E8%87%BA%E5%8C%97%E7%A7%91%E6%8A%80%E5%A4%A7%E5%AD%B8%E7%AC%AC%E4%BA%8C%E6%95%99%E5%AD%B8%E5%A4%A7%E6%A8%93_20250706.jpg) | 阿道 | CC BY-SA 4.0 | 2025-07-06 |
| [commons-169340313](https://commons.wikimedia.org/wiki/File:%E5%9C%8B%E7%AB%8B%E8%87%BA%E5%8C%97%E7%A7%91%E6%8A%80%E5%A4%A7%E5%AD%B8%E5%9C%9F%E6%9C%A8%E5%B7%A5%E7%A8%8B%E9%A4%A8_20250706.jpg) | 阿道 | CC BY-SA 4.0 | 2025-07-06 |
| [commons-169340357](https://commons.wikimedia.org/wiki/File:%E5%9C%8B%E7%AB%8B%E8%87%BA%E5%8C%97%E7%A7%91%E6%8A%80%E5%A4%A7%E5%AD%B8%E8%A8%AD%E8%A8%88%E5%AD%B8%E9%99%A2_20250706.jpg) | 阿道 | CC BY-SA 4.0 | 2025-07-06 |
| [commons-169340459](https://commons.wikimedia.org/wiki/File:%E5%9C%8B%E7%AB%8B%E8%87%BA%E5%8C%97%E7%A7%91%E6%8A%80%E5%A4%A7%E5%AD%B8%E6%9D%90%E8%B3%87%E9%A4%A8_20250706.jpg) | 阿道 | CC BY-SA 4.0 | 2025-07-06 |
| [commons-169340833](https://commons.wikimedia.org/wiki/File:%E5%9C%8B%E7%AB%8B%E8%87%BA%E5%8C%97%E7%A7%91%E6%8A%80%E5%A4%A7%E5%AD%B8%E7%AC%AC%E5%9B%9B%E6%95%99%E5%AD%B8%E5%A4%A7%E6%A8%93_20250706.jpg) | 阿道 | CC BY-SA 4.0 | 2025-07-06 |
| [commons-169341894](https://commons.wikimedia.org/wiki/File:%E5%9C%8B%E7%AB%8B%E8%87%BA%E5%8C%97%E7%A7%91%E6%8A%80%E5%A4%A7%E5%AD%B8%E5%9C%8B%E7%88%B6%E7%99%BE%E5%B9%B4%E8%AA%95%E8%BE%B0%E7%B4%80%E5%BF%B5%E9%A4%A8_20250706.jpg) | 阿道 | CC BY-SA 4.0 | 2025-07-06 |
| [commons-169342055](https://commons.wikimedia.org/wiki/File:%E5%9C%8B%E7%AB%8B%E8%87%BA%E5%8C%97%E7%A7%91%E6%8A%80%E5%A4%A7%E5%AD%B8%E7%AC%AC%E5%85%AD%E6%95%99%E5%AD%B8%E5%A4%A7%E6%A8%93_01_20250706.jpg) | 阿道 | CC BY-SA 4.0 | 2025-07-06 |
| [commons-169343019](https://commons.wikimedia.org/wiki/File:%E5%9C%8B%E7%AB%8B%E8%87%BA%E5%8C%97%E7%A7%91%E6%8A%80%E5%A4%A7%E5%AD%B8%E7%AC%AC%E4%B8%89%E6%95%99%E5%AD%B8%E5%A4%A7%E6%A8%93_01_20250706.jpg) | 阿道 | CC BY-SA 4.0 | 2025-07-06 |
| [commons-169343083](https://commons.wikimedia.org/wiki/File:%E5%9C%8B%E7%AB%8B%E8%87%BA%E5%8C%97%E7%A7%91%E6%8A%80%E5%A4%A7%E5%AD%B8%E7%AC%AC%E4%B8%89%E6%95%99%E5%AD%B8%E5%A4%A7%E6%A8%93_02_20250706.jpg) | 阿道 | CC BY-SA 4.0 | 2025-07-06 |
| [commons-169343709](https://commons.wikimedia.org/wiki/File:NTUT_Yida_Corridor_01_20250706.jpg) | 阿道 | CC BY-SA 4.0 | 2025-07-06 |
| [commons-169343765](https://commons.wikimedia.org/wiki/File:NTUT_Yida_Corridor_03_20250706.jpg) | 阿道 | CC BY-SA 4.0 | 2025-07-06 |
| [commons-169343935](https://commons.wikimedia.org/wiki/File:NTUT_Yida_Corridor_06_20250706.jpg) | 阿道 | CC BY-SA 4.0 | 2025-07-06 |
| [commons-169344089](https://commons.wikimedia.org/wiki/File:%E8%87%BA%E5%8C%97%E5%B7%A5%E6%A5%AD%E5%AD%B8%E6%A0%A1%E4%B8%80%E5%A4%A7%E5%B7%9D%E5%A0%82_20250706.jpg) | 阿道 | CC BY-SA 4.0 | 2025-07-06 |
| [commons-203568216](https://commons.wikimedia.org/wiki/File:Securities_and_Futures_Building_Taipei_20261121.jpg) | Yu tptw | CC BY-SA 4.0 | 2026-11-21 |
| [commons-30738864](https://commons.wikimedia.org/wiki/File:Shihua_Commercial_Building_20131118.jpg) | Solomon203 | CC BY-SA 3.0 | 2013-11-18 |
| [commons-49138802](https://commons.wikimedia.org/wiki/File:%E4%B8%96%E7%95%8C%E8%B2%BF%E6%98%93%E5%A4%A7%E6%A8%93_%E5%BF%A0%E5%AD%9D%E6%96%B0%E7%94%9F%E7%AB%992%E8%99%9F%E5%87%BA%E5%8F%A3_20080717.jpg) | Tianmu peter | CC BY 3.0 |  |
| [commons-49138823](https://commons.wikimedia.org/wiki/File:%E4%B8%96%E7%95%8C%E8%B2%BF%E6%98%93%E5%A4%A7%E6%A8%93_%E5%BF%A0%E5%AD%9D%E6%96%B0%E7%94%9F%E7%AB%992%E8%99%9F%E5%87%BA%E5%8F%A3_20080717c.jpg) | Tianmu peter | CC BY 3.0 |  |
| [commons-49138828](https://commons.wikimedia.org/wiki/File:%E4%B8%96%E7%95%8C%E8%B2%BF%E6%98%93%E5%A4%A7%E6%A8%93_%E5%BF%A0%E5%AD%9D%E6%96%B0%E7%94%9F%E7%AB%992%E8%99%9F%E5%87%BA%E5%8F%A3_20080717b.jpg) | Tianmu peter | CC BY 3.0 |  |
| [commons-52758449](https://commons.wikimedia.org/wiki/File:KDM_Hotel_20161031.jpg) | Solomon203 | CC BY-SA 4.0 | 2016-10-31 |
| [commons-52794782](https://commons.wikimedia.org/wiki/File:KDM_Hotel_entry_20161031.jpg) | Solomon203 | CC BY-SA 4.0 | 2016-10-31 |
| [commons-56459780](https://commons.wikimedia.org/wiki/File:%E5%8F%B0%E5%8C%97%E7%A7%91%E6%8A%80%E5%A4%A7%E5%AD%B8_Taipei_University_of_Technology_-_panoramio.jpg) | lienyuan lee | CC BY 3.0 |  |
| [commons-67133768](https://commons.wikimedia.org/wiki/File:%E5%B7%A5%E5%B0%88%E4%B8%80%E5%A4%A7%E5%B7%9D%E5%A0%82.jpg) | 林高志 | CC BY-SA 4.0 | 2018-03-07 |
| [commons-7389282](https://commons.wikimedia.org/wiki/File:Ntut_design.jpg) | 玄史生 | CC BY-SA 3.0 | 2009-07-25 |
