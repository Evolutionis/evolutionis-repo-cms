import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma.service';
import { ContratosController } from './contratos.controller';
import { ContratosService } from './contratos.service';

@Module({
  // AuthModule traz o RolesGuard: excluir contrato gerado é só para ADMIN.
  imports: [AuthModule],
  controllers: [ContratosController],
  providers: [ContratosService, PrismaService],
})
export class ContratosModule {}
