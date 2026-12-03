import { Module } from '@nestjs/common';
import { CustomerController } from './customer.controller';
import { CustomerAddressController } from './customer-address.controller';
import { CustomerService } from './customer.service';
import { CustomerAddressService } from './customer-address.service';

@Module({
  controllers: [CustomerController, CustomerAddressController],
  providers: [CustomerService, CustomerAddressService],
  exports: [CustomerService],
})
export class CustomerModule {}
