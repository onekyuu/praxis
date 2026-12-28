import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
    ]

    operations = [
        migrations.CreateModel(
            name='Stock',
            fields=[
                ('sku', models.CharField(max_length=12, primary_key=True, serialize=False)),
                ('available', models.PositiveIntegerField()),
            ],
        ),
        migrations.CreateModel(
            name='Order',
            fields=[
                ('reference', models.CharField(max_length=32, primary_key=True, serialize=False)),
                ('quantity', models.PositiveSmallIntegerField()),
                ('status', models.CharField(choices=[('reserved', 'Reserved'), ('pending', 'Pending'), ('refunded', 'Refunded')], default='reserved', max_length=12)),
                ('stock', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to='ledger.stock')),
            ],
            options={
                'constraints': [models.CheckConstraint(condition=models.Q(('quantity__range', (1, 8))), name='valid_quantity'), models.CheckConstraint(condition=models.Q(('status__in', ['reserved', 'pending', 'refunded'])), name='valid_status')],
            },
        ),
    ]
