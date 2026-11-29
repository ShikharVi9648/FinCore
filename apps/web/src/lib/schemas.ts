import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

export const transferFormSchema = z.object({
  fromAccountId: z.string().uuid('Select a valid source account'),
  toAccountNumber: z.string().min(4, 'Enter destination account number'),
  amount: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'Enter a valid positive amount (up to 2 decimal places)')
    .refine((val) => Number(val) > 0, 'Amount must be greater than zero'),
  currency: z.enum(['USD', 'EUR', 'GBP']).default('USD'),
  description: z.string().min(2, 'Enter a short memo').max(255),
});

export const beneficiaryFormSchema = z.object({
  nickname: z.string().min(2, 'Nickname must be at least 2 characters').max(60),
  recipientName: z.string().min(2, 'Recipient name is required').max(120),
  bankName: z.string().min(2, 'Bank name is required').max(120),
  accountNumber: z.string().min(4, 'Account number must be at least 4 characters').max(34),
  routingCode: z.string().min(3, 'Routing code is required').max(20),
  currency: z.enum(['USD', 'EUR', 'GBP']).default('USD'),
});

export const disputeFormSchema = z.object({
  transactionId: z.string().uuid('Select a valid transaction'),
  reason: z.string().min(5, 'Describe the dispute reason (at least 5 characters)').max(500),
});
