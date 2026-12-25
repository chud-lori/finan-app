const { shell, heading, paragraph, escapeHtml } = require('./monthlyReport');

const yearRecapEmail = ({ year, inProgress, months, transactions, appUrl, unsubscribeUrl }) => {
  const title = inProgress ? `Your ${year} so far is ready to play` : `Your ${year} is ready to play`;
  return {
    subject: title,
    html: shell({
      kind: 'Year in review',
      preheader: 'Your year in money, as a short story with music.',
      monthLabel: 'Your year in money',
      headlineLabel: inProgress ? 'So far this year' : 'Ready to play',
      headline: String(year),
      caption: `You recorded ${transactions} ${transactions === 1 ? 'transaction' : 'transactions'} over ${months} months. Watch them back as a short story with music.`,
      sections: [
        heading('In your story')
          + paragraph('See what came in, where it went, and how your months compared.')
          + paragraph('At the end you can save it as a picture, or as a video in most browsers. You choose whether the video shows your amounts.', '10px 0 0'),
      ],
      ctaLabel: 'Play my year',
      ctaUrl: `${appUrl}/recap`,
      secondary: 'You may be asked to sign in first.',
      footnote: `You get this because you have a Finan account. <a href="${escapeHtml(unsubscribeUrl)}" style="color:#5b6675;text-decoration:underline">Unsubscribe from news emails</a>`,
    }),
  };
};

module.exports = { yearRecapEmail };
