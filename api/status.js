// Tells the website which optional features are switched on. It never returns a key.
module.exports = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    live: true,
    inbox: !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID),
    ai: !!(process.env.ANTHROPIC_API_KEY && process.env.AI_REVIEW === 'on')
  });
};
