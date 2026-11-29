import { Router } from 'express';
import { EntryDirection } from '@prisma/client';
import { addMoney, formatMoneyDisplay } from '../../lib/decimal.js';
import { NotFoundError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { requireAuth } from '../../middleware/authMiddleware.js';
import { assertResourceOwnershipOrPermission } from '../auth/rbac.js';

export const statementsRouter = Router();

statementsRouter.get('/:accountId', requireAuth, async (req, res, next) => {
  try {
    const account = await prisma.account.findUnique({ where: { id: String(req.params.accountId) } });
    if (!account) throw new NotFoundError('Account not found');
    assertResourceOwnershipOrPermission(req.user!, account.userId, 'OPS_REPORT_READ');

    const fromDate = req.query.from ? new Date(String(req.query.from)) : new Date(Date.now() - 30 * 86400_000);
    const toDate = req.query.to ? new Date(String(req.query.to)) : new Date();
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50)));
    const skip = (page - 1) * limit;

    const where = {
      accountId: account.id,
      createdAt: { gte: fromDate, lte: toDate },
    };

    const [entries, total] = await Promise.all([
      prisma.ledgerEntry.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          transaction: { select: { referenceCode: true, type: true, status: true } },
        },
      }),
      prisma.ledgerEntry.count({ where }),
    ]);

    let totalDebits = '0.0000';
    let totalCredits = '0.0000';
    for (const e of entries) {
      if (e.direction === EntryDirection.DEBIT) {
        totalDebits = addMoney(totalDebits, e.amount.toString());
      } else {
        totalCredits = addMoney(totalCredits, e.amount.toString());
      }
    }

    if (req.query.format === 'csv') {
      const header = 'entryId,createdAt,referenceCode,type,direction,amount,currency,balanceAfter,description';
      const rows = entries.map((e) =>
        [
          e.id,
          e.createdAt.toISOString(),
          e.transaction.referenceCode,
          e.transaction.type,
          e.direction,
          e.amount.toString(),
          e.currency,
          e.balanceAfter.toString(),
          `"${e.description.replace(/"/g, '""')}"`,
        ].join(','),
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="statement-${account.accountNumber}.csv"`);
      res.status(200).send([header, ...rows].join('\n'));
      return;
    }

    res.status(200).json({
      data: {
        accountId: account.id,
        accountNumber: account.accountNumber,
        currency: account.currency,
        simulatedNotice: 'Simulated statement for educational evaluation',
        period: { from: fromDate.toISOString(), to: toDate.toISOString() },
        closingBalance: account.balance.toString(),
        closingBalanceFormatted: formatMoneyDisplay(account.balance.toString()),
        totalDebits,
        totalCredits,
        entries,
      },
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});
