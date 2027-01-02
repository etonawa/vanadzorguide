---
title: Отключения в Ванадзоре
description: Объявления об отключениях электричества, воды и газа в Ванадзоре, Гугарке и Дарпасе. Поиск по улице и району.
sidebar:
  label: Отключения
  order: 211
tableOfContents: false
prev: false
next: false
---

Здесь собраны текущие и предстоящие отключения в Ванадзоре, Гугарке и Дарпасе. Операторы могут отключить только часть улицы. Время указано по Армении.

<section class="outage-preview outage-full" data-outages aria-label="Объявления операторов" data-pagefind-ignore>
  <div class="outage-filters">
    <select aria-label="Услуга" data-service><option value="">Все услуги</option><option value="electricity">Электричество</option><option value="water">Вода</option><option value="gas">Газ</option></select>
    <select aria-label="Период" data-period><option value="">Все периоды</option><option value="now">Сейчас</option><option value="future">Предстоящие</option></select>
    <select aria-label="Район" data-zone><option value="">Все районы</option></select>
    <input type="search" aria-label="Улица" data-street placeholder="Название улицы">
  </div>
  <small data-stamp role="status">Проверяем объявления…</small>
  <div data-results></div>
  <details><summary>Обновление данных</summary><div data-health></div></details>
</section>
<script type="module" src="/outages.js"></script>

Если оператор не сообщил время окончания, показываем ориентировочный срок. Для электричества это один час с начала отключения, для воды и газа — четыре часа. Подачу могут восстановить раньше или позже.

Объявления об электричестве без точного адреса видны при выборе «Все районы». Газовые работы без указания улиц пропускаем. Отсутствие объявления не гарантирует, что перебоев нет.

[Контакты коммунальных служб](/utilities/#контакты-служб)
