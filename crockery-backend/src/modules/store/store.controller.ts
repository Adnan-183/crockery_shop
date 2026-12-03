import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { StoreService } from './store.service';
import { CreateStoreDto, GetStoresQueryDto, UpdateStoreDto } from './dto';
import { JwtGuard, PlatformAdminGuard } from '../../core/guards';

@ApiTags('stores')
@UseGuards(JwtGuard, PlatformAdminGuard)
@Controller('stores')
export class StoreController {
  constructor(private readonly storeService: StoreService) {}

  @Post()
  @HttpCode(201)
  create(@Body() createStoreDto: CreateStoreDto) {
    return this.storeService.create(createStoreDto);
  }

  @Get()
  @HttpCode(200)
  findAll(@Query() query: GetStoresQueryDto) {
    return this.storeService.findAll(query);
  }

  @Get(':id')
  @HttpCode(200)
  findOne(@Param('id') id: string) {
    return this.storeService.findOne(id);
  }

  @Patch(':id')
  @HttpCode(200)
  update(@Param('id') id: string, @Body() updateStoreDto: UpdateStoreDto) {
    return this.storeService.update(id, updateStoreDto);
  }

  @Patch(':id/activate')
  @HttpCode(200)
  activate(@Param('id') id: string) {
    return this.storeService.activate(id);
  }

  @Patch(':id/deactivate')
  @HttpCode(200)
  deactivate(@Param('id') id: string) {
    return this.storeService.deactivate(id);
  }
}
