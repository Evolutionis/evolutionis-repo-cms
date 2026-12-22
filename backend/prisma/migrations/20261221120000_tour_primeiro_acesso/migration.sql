-- Tour de primeiro acesso: quando cada conta concluiu ou pulou. Contas que já
-- existem ficam nulas de propósito, para verem o tour uma vez.
ALTER TABLE "AdminUser" ADD COLUMN "tourVistoEm" TIMESTAMP(3);
