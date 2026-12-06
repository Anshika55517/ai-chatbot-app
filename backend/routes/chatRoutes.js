const express = require('express');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const Chat = require('../models/Chat');
const User = require('../models/User');
const authMiddleware = require('../middleware/authMiddleware');

const router = express.Router();
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// 1. User ki saari purani chats lana
router.get('/history', authMiddleware, async (req, res) => {
  try {
    const chats = await Chat.find({ userId: req.user.id }).sort({ updatedAt: -1 });
    res.json({ chats });
  } catch (error) {
    res.status(500).json({ message: 'Failed to load chat history.', error: error.message });
  }
});

// 2. Naya message bhejna, Gemini AI se jawab lana, aur MongoDB mein save karna
router.post('/message', authMiddleware, async (req, res) => {
  try {
    const { message, chatId, category = 'casual' } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({ message: 'Message cannot be empty.' });
    }

    let chat;
    if (chatId) {
      chat = await Chat.findOne({ _id: chatId, userId: req.user.id });
    }

    if (!chat) {
      chat = await Chat.create({
        userId: req.user.id,
        title: message.trim().slice(0, 35),
        category,
        messages: [],
      });
    }

    // User ka message add karna
    chat.messages.push({
      sender: 'user',
      text: message.trim(),
    });

    // Category ke hisaab se AI ka style set karna
    const styleInstructions = {
      casual: 'Reply in a friendly, clear, and conversational tone.',
      professional: 'Reply in a concise, formal, and structured business tone.',
      creative: 'Reply imaginatively with vivid language and creative ideas.',
      coding: 'Reply with clean, well-commented code examples and clear technical explanations.',
    };

    const model = genAI.getGenerativeModel({
      model: 'gemini-2.5-flash',
      systemInstruction: styleInstructions[category] || styleInstructions.casual,
    });

    const aiResult = await model.generateContent(message.trim());
    const botReply = aiResult.response.text() || 'Sorry, I could not generate a response.';

    // AI ka jawab add karna
    chat.messages.push({
      sender: 'bot',
      text: botReply,
    });

    await chat.save();

    res.json({
      chat,
      reply: botReply,
    });
  } catch (error) {
    res.status(500).json({ message: 'Error generating AI response.', error: error.message });
  }
});

// 3. AI response ko rate karna ('up' ya 'down')
router.patch('/:chatId/messages/:messageId/rate', authMiddleware, async (req, res) => {
  try {
    const { rating } = req.body;
    const chat = await Chat.findOne({ _id: req.params.chatId, userId: req.user.id });

    if (!chat) {
      return res.status(404).json({ message: 'Chat not found.' });
    }

    const msg = chat.messages.id(req.params.messageId);
    if (!msg) {
      return res.status(404).json({ message: 'Message not found.' });
    }

    msg.rating = rating === 'up' || rating === 'down' ? rating : null;
    await chat.save();

    res.json({ chat });
  } catch (error) {
    res.status(500).json({ message: 'Failed to save rating.', error: error.message });
  }
});

// 4. Admin analytics (basic usage stats)
router.get('/analytics/overview', authMiddleware, async (req, res) => {
  try {
    const totalUsers = await User.countDocuments();
    const totalChats = await Chat.countDocuments();
    const chats = await Chat.find({}, 'messages');

    let totalMessages = 0;
    let positiveRatings = 0;

    for (const c of chats) {
      totalMessages += c.messages.length;
      for (const m of c.messages) {
        if (m.rating === 'up') positiveRatings += 1;
      }
    }

    res.json({
      totalUsers,
      totalChats,
      totalMessages,
      positiveRatings,
    });
  } catch (error) {
    res.status(500).json({ message: 'Failed to load analytics.', error: error.message });
  }
});

module.exports = router;